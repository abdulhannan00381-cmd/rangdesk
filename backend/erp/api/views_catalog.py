from collections import defaultdict

from django.db import transaction
from django.db.models import Q
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..models import SKU, Brand, Category, Location, MovementKind, Product, StockCount, StockLevel, StockMovement, StockTransfer
from ..services import stock
from ..services.common import ZERO, BusinessError, D, audit, can, require
from ..services.reports import low_stock, stock_valuation
from .base import body, created, export, paginate
from .serial import n, sku_dict


def levels_map(sku_ids=None):
    out = defaultdict(dict)
    qs = StockLevel.objects.all()
    if sku_ids is not None:
        qs = qs.filter(sku_id__in=sku_ids)
    for l in qs:
        out[l.sku_id][l.location_id] = l.qty
    return out


@api_view(["GET"])
def categories(request):
    counts = defaultdict(int)
    for s in SKU.objects.filter(is_active=True).select_related("product"):
        counts[s.product.category_id] += 1
    return Response([dict(id=c.id, code=c.code, name_en=c.name_en, name_ur=c.name_ur, count=counts[c.id]) for c in Category.objects.all()])


@api_view(["GET"])
def brands(request):
    return Response([dict(id=b.id, name_en=b.name_en, name_ur=b.name_ur, source_note=b.source_note) for b in Brand.objects.order_by("name_en")])


def sku_qs(request):
    qs = SKU.objects.select_related("product", "product__brand", "product__category")
    q = request.query_params
    if q.get("active", "1") == "1":
        qs = qs.filter(is_active=True)
    if q.get("category"):
        qs = qs.filter(product__category_id=q["category"])
    if q.get("kind"):
        qs = qs.filter(product__kind__in=q["kind"].split(","))
    if q.get("favorites") == "1":
        qs = qs.filter(is_favorite=True)
    if q.get("search"):
        t = q["search"].strip()
        qs = qs.filter(Q(sku__icontains=t) | Q(barcode=t) | Q(product__name_en__icontains=t) | Q(product__name_ur__icontains=t) | Q(shade_name_en__icontains=t)
                       | Q(shade_name_ur__icontains=t) | Q(shade_code__iexact=t) | Q(product__brand__name_en__icontains=t))
    return qs


@api_view(["GET", "POST"])
def skus(request):
    if request.method == "POST":
        require(request.user, "edit_catalog")
        return created(_save_sku(request, None))
    qs = sku_qs(request)
    items = list(qs)
    lv = levels_map([s.id for s in items])
    loc = request.query_params.get("location")
    rows = [sku_dict(s, request.user, lv.get(s.id, {})) for s in items]
    if request.query_params.get("in_stock") == "1":
        rows = [r for r in rows if (r["stock"].get(str(loc), 0) if loc else r["on_hand"]) > 0]
    st = request.query_params.get("status")
    if st:
        def status_of(r):
            return "out" if r["on_hand"] <= 0 else "low" if r["reorder_level"] and r["on_hand"] <= r["reorder_level"] else "ok"
        rows = [r for r in rows if status_of(r) == st]
    resp = export(request, "products", [("sku", "SKU"), ("name_en", "Product"), ("shade_en", "Shade"), ("pack_en", "Pack"), ("brand", "Brand"),
                                        ("price", "Price"), ("on_hand", "On hand")] + ([("avg_cost", "Avg cost")] if can(request.user, "view_cost") else []),
                  rows, title="Products")
    return resp or Response(rows)


@api_view(["GET"])
def sku_lookup(request):
    code = (request.query_params.get("code") or "").strip()
    s = SKU.objects.select_related("product", "product__brand", "product__category").filter(Q(barcode=code) | Q(sku__iexact=code), is_active=True).first()
    if not s:
        raise BusinessError("No product with this barcode.", "not_found", status=404)
    return Response(sku_dict(s, request.user, levels_map([s.id]).get(s.id, {})))


@api_view(["GET", "PATCH"])
def sku_detail(request, pk):
    s = SKU.objects.select_related("product", "product__brand", "product__category").get(pk=pk)
    if request.method == "PATCH":
        require(request.user, "edit_catalog")
        return Response(_save_sku(request, s))
    d = sku_dict(s, request.user, levels_map([s.id]).get(s.id, {}))
    d["movements"] = [movement_dict(m) for m in s.movements.select_related("location", "user")[:30]]
    return Response(d)


def _save_sku(request, s):
    d = body(request)
    with transaction.atomic():
        if s is None:
            if d.get("product"):
                product = Product.objects.get(pk=d["product"])
            else:
                cat = Category.objects.filter(pk=d.get("category")).first()
                brand = Brand.objects.filter(pk=d.get("brand")).first()
                if not cat or not brand or not (d.get("name_en") or "").strip():
                    raise BusinessError("Product name, category and brand are required.", "required")
                product = Product.objects.create(name_en=d["name_en"].strip(), name_ur=(d.get("name_ur") or "").strip(), category=cat, brand=brand,
                                                 kind=d.get("kind") or "paint", finish=d.get("finish", ""), illustration=d.get("illustration") or "can")
            s = SKU(product=product)
        else:
            product = s.product
            for f_src, f_dst in (("name_en", "name_en"), ("name_ur", "name_ur"), ("finish", "finish")):
                if f_src in d:
                    setattr(product, f_dst, d[f_src])
            if "coverage" in d:
                product.coverage_sqft_per_litre = D(d["coverage"]) or None
            product.save()
        for f_src, f_dst in (("sku", "sku"), ("barcode", "barcode"), ("shade_en", "shade_name_en"), ("shade_ur", "shade_name_ur"), ("shade_code", "shade_code"),
                             ("swatch", "swatch_hex"), ("pack_en", "pack_label_en"), ("pack_ur", "pack_label_ur"), ("pack_unit", "pack_unit")):
            if f_src in d:
                setattr(s, f_dst, (d[f_src] or "").strip())
        for f_src, f_dst in (("pack_size", "pack_size"), ("price", "sale_price"), ("reorder_level", "reorder_level")):
            if f_src in d:
                v = D(d[f_src], f_src)
                if v < 0:
                    raise BusinessError(f"{f_src} cannot be negative.", "negative")
                setattr(s, f_dst, v)
        for f_src, f_dst in (("painter_price", "painter_price"), ("contractor_price", "contractor_price")):
            if f_src in d:
                setattr(s, f_dst, D(d[f_src]) if d[f_src] not in (None, "") else None)
        if "cost_price" in d:
            require(request.user, "edit_cost")
            s.cost_price = D(d["cost_price"], "cost")
        for f in ("is_active", "is_favorite", "track_lot"):
            if f in d:
                setattr(s, f, bool(d[f]))
        if not s.sku or not s.barcode or not s.pack_label_en or not s.pack_size or not s.pack_unit or s.sale_price is None:
            raise BusinessError("SKU code, barcode, pack, size, unit and price are required.", "required")
        if SKU.objects.exclude(pk=s.pk).filter(Q(sku__iexact=s.sku) | Q(barcode=s.barcode)).exists():
            raise BusinessError("Another product already uses this SKU code or barcode.", "duplicate")
        s.save()
        audit(request.user, "sku_saved", s, sku=s.sku, price=s.sale_price)
    s = SKU.objects.select_related("product", "product__brand", "product__category").get(pk=s.pk)
    return sku_dict(s, request.user, levels_map([s.id]).get(s.id, {}))


def movement_dict(m):
    return dict(id=m.id, date=m.created_at, sku=m.sku_id, code=m.sku.sku, name_en=f"{m.sku.product.name_en} {m.sku.shade_name_en} {m.sku.pack_label_en}".strip(),
                name_ur=f"{m.sku.product.name_ur} {m.sku.shade_name_ur} {m.sku.pack_label_ur}".strip(), location=m.location.name_en, kind=m.kind,
                qty=n(m.qty.normalize()), balance_after=n(m.balance_after.normalize()), ref_no=m.ref_no, ref_type=m.ref_type, reason=m.reason,
                lot_no=m.lot_no, user=m.user.display_name if m.user else "")


@api_view(["GET"])
def movements(request):
    qs = StockMovement.objects.select_related("sku", "sku__product", "location", "user")
    q = request.query_params
    if q.get("sku"):
        qs = qs.filter(sku_id=q["sku"])
    if q.get("kind"):
        qs = qs.filter(kind__in=q["kind"].split(","))
    if q.get("location"):
        qs = qs.filter(location_id=q["location"])
    if q.get("search"):
        t = q["search"]
        qs = qs.filter(Q(sku__sku__icontains=t) | Q(sku__product__name_en__icontains=t) | Q(ref_no__icontains=t) | Q(reason__icontains=t))
    if q.get("export"):
        return export(request, "stock-movements", [("date", "When"), ("code", "SKU"), ("name_en", "Product"), ("kind", "Type"), ("qty", "Qty"),
                                                   ("balance_after", "Balance"), ("ref_no", "Ref"), ("location", "Location"), ("reason", "Reason"), ("user", "By")],
                      [movement_dict(m) for m in qs[:5000]], title="Stock movements")
    return paginate(request, qs, movement_dict)


@api_view(["POST"])
def adjust(request):
    require(request.user, "stock_adjust")
    d = body(request)
    sku = SKU.objects.get(pk=d.get("sku"))
    loc = Location.objects.get(pk=d.get("location")) if d.get("location") else stock.default_location()
    with transaction.atomic():
        mv = stock.adjust(sku, loc, D(d.get("qty"), "qty"), d.get("kind") or MovementKind.ADJUSTMENT, d.get("reason") or "", request.user)
    return created(movement_dict(mv))


@api_view(["GET", "POST"])
def transfers(request):
    if request.method == "POST":
        require(request.user, "stock_adjust")
        d = body(request)
        items = [(SKU.objects.get(pk=l["sku"]), D(l.get("qty"), "qty")) for l in d.get("lines") or []]
        with transaction.atomic():
            t = stock.transfer(Location.objects.get(pk=d.get("from")), Location.objects.get(pk=d.get("to")), items, request.user, d.get("note") or "")
        return created(dict(id=t.id, number=t.number))
    qs = StockTransfer.objects.select_related("from_location", "to_location", "user").prefetch_related("lines__sku__product").order_by("-date")
    return paginate(request, qs, lambda t: dict(id=t.id, number=t.number, date=t.date, from_name=t.from_location.name_en, to_name=t.to_location.name_en,
                                                note=t.note, user=t.user.display_name,
                                                lines=[dict(code=l.sku.sku, name_en=f"{l.sku.product.name_en} {l.sku.shade_name_en} {l.sku.pack_label_en}".strip(),
                                                            qty=n(l.qty.normalize())) for l in t.lines.all()]))


@api_view(["GET", "POST"])
def counts(request):
    if request.method == "POST":
        require(request.user, "stock_adjust")
        d = body(request)
        loc = Location.objects.get(pk=d.get("location")) if d.get("location") else stock.default_location()
        items = [(SKU.objects.get(pk=l["sku"]), D(l.get("counted"), "counted")) for l in d.get("lines") or []]
        if not items:
            raise BusinessError("Count at least one item.", "empty")
        with transaction.atomic():
            c = stock.create_count(loc, items, request.user, d.get("note") or "")
            if d.get("post"):
                stock.post_count(c, request.user)
        return created(count_dict(c, request.user))
    return paginate(request, StockCount.objects.select_related("location", "user").order_by("-created_at"), lambda c: count_dict(c, request.user))


def count_dict(c, user):
    lines = list(c.lines.select_related("sku", "sku__product"))
    show_cost = can(user, "view_cost")
    return dict(id=c.id, number=c.number, location=c.location.name_en, status=c.status, created_at=c.created_at, posted_at=c.posted_at, note=c.note,
                user=c.user.display_name if c.user else "", items=len(lines),
                variance_value=n(sum(((l.counted_qty - l.system_qty) * l.sku.avg_cost for l in lines), ZERO).quantize(D("0.01"))) if show_cost else None,
                lines=[dict(sku=l.sku_id, code=l.sku.sku, name_en=f"{l.sku.product.name_en} {l.sku.shade_name_en} {l.sku.pack_label_en}".strip(),
                            system=n(l.system_qty.normalize()), counted=n(l.counted_qty.normalize()), diff=n((l.counted_qty - l.system_qty).normalize())) for l in lines])


@api_view(["POST"])
def post_count(request, pk):
    require(request.user, "stock_adjust")
    with transaction.atomic():
        c = stock.post_count(StockCount.objects.select_for_update().get(pk=pk), request.user)
    return Response(count_dict(c, request.user))


@api_view(["GET"])
def low(request):
    return Response(low_stock())


@api_view(["GET"])
def valuation(request):
    require(request.user, "view_cost")
    v = stock_valuation()
    resp = export(request, "stock-valuation", [("code", "SKU"), ("name_en", "Product"), ("category", "Category"), ("qty", "Qty"), ("avg_cost", "Avg cost"),
                                               ("value", "Value"), ("retail_value", "Retail value")], v["rows"], title="Stock valuation", totals={"name_en": "Total", "value": v["total"]})
    return resp or Response(dict(rows=v["rows"], total=n(v["total"]), ledger_inventory=n(v["ledger_inventory"])))
