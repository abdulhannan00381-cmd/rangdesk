from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..models import Customer, CustomerReceipt, Location, MixJob, Quotation, Sale, SaleLine, SaleReturn, Shift
from ..services import accounts as acc_svc
from ..services import ledger, reports
from ..services import sales as svc
from ..services.common import BusinessError, D, audit, can, local_now, require
from .base import body, created, export, paginate, parse_date
from .pdf import document_response
from .serial import customer_dict, n, quotation_dict, sale_dict


# ---- Customers ----------------------------------------------------------------------------

def balances_map():
    from collections import defaultdict
    from django.db.models import Sum
    from ..models import JournalLine
    out = defaultdict(lambda: D(0))
    for r in JournalLine.objects.filter(account__code=ledger.AR, customer__isnull=False).values("customer").annotate(dr=Sum("debit"), cr=Sum("credit")):
        out[r["customer"]] = r["dr"] - r["cr"]
    return out


@api_view(["GET", "POST"])
def customers(request):
    if request.method == "POST":
        require(request.user, "customers_edit")
        d = body(request)
        with transaction.atomic():
            c = _save_customer(Customer(), d, request.user)
            opening = D(d.get("opening_balance"))
            if opening:
                require(request.user, "journals")
                c.opening_balance = opening
                c.save(update_fields=["opening_balance"])
                acc_svc.opening_customer_balance(c, opening, request.user)
        return created(customer_dict(c, ledger.customer_balance(c)))
    qs = Customer.objects.all().order_by("name_en")
    q = request.query_params
    if q.get("active", "1") == "1":
        qs = qs.filter(is_active=True)
    if q.get("search"):
        t = q["search"].strip()
        qs = qs.filter(Q(name_en__icontains=t) | Q(name_ur__icontains=t) | Q(phone__icontains=t))
    if q.get("kind"):
        qs = qs.filter(kind=q["kind"])
    bal = balances_map()
    rec = {r["customer"]: r for r in reports.receivables()["rows"]}
    rows = []
    for c in qs:
        d = customer_dict(c, bal[c.id])
        r = rec.get(c.id)
        d["overdue"] = n(r["overdue"]) if r else 0
        d["oldest_days"] = r["oldest_days"] if r else None
        rows.append(d)
    if q.get("filter") == "due":
        rows = [r for r in rows if r["balance"] > 0]
    elif q.get("filter") == "overdue":
        rows = [r for r in rows if r["overdue"] > 0]
    elif q.get("filter") == "over_limit":
        rows = [r for r in rows if r["balance"] > r["credit_limit"]]
    if q.get("sort") == "balance":
        rows.sort(key=lambda r: -r["balance"])
    return Response(rows)


def _save_customer(c, d, user):
    if "name_en" in d or not c.pk:
        name = (d.get("name_en") or "").strip()
        if not name:
            raise BusinessError("Customer name is required.", "required")
        c.name_en = name[:120]
    for f in ("name_ur", "phone", "address", "notes"):
        if f in d:
            setattr(c, f, (d[f] or "").strip())
    if d.get("kind") in ("retail", "painter", "contractor"):
        c.kind = d["kind"]
    if d.get("price_tier") in ("retail", "painter", "contractor"):
        c.price_tier = d["price_tier"]
    if "credit_limit" in d:
        limit = D(d["credit_limit"], "credit limit")
        if limit < 0:
            raise BusinessError("Credit limit cannot be negative.", "negative")
        if c.pk and limit != c.credit_limit and not can(user, "credit_override"):
            raise BusinessError("Only a manager can change credit limits.", "forbidden", status=403)
        c.credit_limit = limit
    if "payment_terms_days" in d:
        c.payment_terms_days = int(d["payment_terms_days"] or 0)
    if "is_active" in d:
        c.is_active = bool(d["is_active"])
    if c.phone and Customer.objects.exclude(pk=c.pk).filter(phone=c.phone, is_active=True).exists():
        raise BusinessError("Another customer already has this phone number.", "duplicate_phone")
    c.save()
    audit(user, "customer_saved", c, limit=c.credit_limit)
    return c


@api_view(["GET", "PATCH"])
def customer_detail(request, pk):
    c = Customer.objects.get(pk=pk)
    if request.method == "PATCH":
        require(request.user, "customers_edit")
        with transaction.atomic():
            _save_customer(c, body(request), request.user)
    d = customer_dict(c, ledger.customer_balance(c))
    rec = next((r for r in reports.receivables()["rows"] if r["customer"] == c.id), None)
    d["ageing"] = {k: n(rec[k]) for k in ("0_30", "31_60", "61_90", "90_plus")} if rec else {"0_30": 0, "31_60": 0, "61_90": 0, "90_plus": 0}
    d["overdue"] = n(rec["overdue"]) if rec else 0
    last = c.receipts.order_by("-date").first()
    d["last_payment"] = dict(date=last.date, amount=n(last.amount), method=last.method) if last else None
    return Response(d)


@api_view(["GET"])
def customer_ledger(request, pk):
    c = Customer.objects.get(pk=pk)
    rows = reports.party_ledger(customer=c)
    resp = export(request, f"khata-{c.id}", [("date", "Date"), ("source_no", "Ref"), ("memo", "Details"), ("debit", "Debit"), ("credit", "Credit"), ("balance", "Balance")],
                  rows, title=f"Customer statement · {c.name_en}", subtitle=c.phone)
    if resp:
        return resp
    return Response([{**r, "debit": n(r["debit"]), "credit": n(r["credit"]), "balance": n(r["balance"])} for r in rows])


@api_view(["GET"])
def customer_shades(request, pk):
    lines = (SaleLine.objects.filter(sale__customer_id=pk).select_related("sku", "sku__product", "sale", "mix_job").order_by("-sale__date")[:200])
    seen, out = set(), []
    for l in lines:
        if l.mix_job_id:
            key = ("mix", l.mix_job.recipe_id or l.mix_job.shade_label)
            label_en, label_ur, sw = l.mix_job.shade_label, l.mix_job.shade_label, l.mix_job.preview_hex
        elif l.sku.shade_name_en:
            key = ("sku", l.sku.product_id, l.sku.shade_name_en)
            label_en, label_ur, sw = l.sku.shade_name_en, l.sku.shade_name_ur, l.sku.swatch_hex
        else:
            continue
        if key in seen:
            continue
        seen.add(key)
        out.append(dict(shade_en=label_en, shade_ur=label_ur, swatch=sw, product_en=l.sku.product.name_en, product_ur=l.sku.product.name_ur,
                        last_date=l.sale.date, invoice=l.sale.number, tinted=bool(l.mix_job_id), recipe=l.mix_job.recipe_label if l.mix_job_id else "",
                        mix_job=l.mix_job.number if l.mix_job_id else None))
    return Response(out)


@api_view(["GET"])
def customer_statement_pdf(request, pk):
    c = Customer.objects.get(pk=pk)
    rows = reports.party_ledger(customer=c)
    lang = request.query_params.get("lang", "en")
    return document_response("pdf/statement.html", dict(c=c, rows=rows, balance=ledger.customer_balance(c), lang=lang, now=local_now()), f"statement-{c.id}")


# ---- Khata receipts -----------------------------------------------------------------------

def receipt_dict(r):
    return dict(id=r.id, number=r.number, date=r.date, customer=r.customer_id, customer_name=r.customer.name_en, customer_name_ur=r.customer.name_ur,
                amount=n(r.amount), method=r.method, reference=r.reference, note=r.note, user=r.user.display_name, journal=r.journal.number if r.journal_id else None,
                balance_after=n(ledger.customer_balance(r.customer, as_of=r.date)))


@api_view(["GET", "POST"])
def receipts(request):
    if request.method == "POST":
        r = svc.receive_payment(body(request), request.user)
        return created(receipt_dict(r))
    qs = CustomerReceipt.objects.select_related("customer", "user", "journal").order_by("-date")
    if request.query_params.get("customer"):
        qs = qs.filter(customer_id=request.query_params["customer"])
    return paginate(request, qs, receipt_dict)


@api_view(["GET"])
def receipt_detail(request, pk):
    return Response(receipt_dict(CustomerReceipt.objects.select_related("customer", "user", "journal").get(pk=pk)))


# ---- Sales --------------------------------------------------------------------------------

@api_view(["GET", "POST"])
def sales(request):
    if request.method == "POST":
        s = svc.create_sale(body(request), request.user)
        return created(sale_dict(s, request.user))
    qs = Sale.objects.select_related("cashier", "quotation").order_by("-date", "-id")
    q = request.query_params
    if q.get("search"):
        t = q["search"].strip()
        qs = qs.filter(Q(number__icontains=t) | Q(customer_name__icontains=t) | Q(customer_phone__icontains=t))
    if q.get("customer"):
        qs = qs.filter(customer_id=q["customer"])
    d1, d2 = parse_date(q.get("from")), parse_date(q.get("to"))
    if d1:
        qs = qs.filter(date__gte=reports.day_start(d1))
    if d2:
        qs = qs.filter(date__lte=reports.day_end(d2))
    if q.get("status") == "credit":
        qs = qs.filter(credit_amount__gt=0)
    if not can(request.user, "reports"):
        qs = qs.filter(cashier=request.user)
    if q.get("export"):
        rows = [sale_dict(s, request.user, full=False) for s in qs[:5000]]
        return export(request, "invoices", [("number", "Invoice"), ("date", "Date"), ("customer_name", "Customer"), ("cashier", "Cashier"),
                                            ("total", "Total"), ("paid_total", "Paid"), ("credit_amount", "Udhaar"), ("returned_total", "Returned"), ("status", "Status")],
                      rows, title="Invoices")
    return paginate(request, qs, lambda s: sale_dict(s, request.user, full=False))


@api_view(["GET"])
def sale_detail(request, pk):
    s = Sale.objects.select_related("cashier", "customer", "quotation", "journal").get(pk=pk)
    if not can(request.user, "reports") and s.cashier_id != request.user.id:
        raise BusinessError("You can only open your own invoices.", "forbidden", status=403)
    return Response(sale_dict(s, request.user))


@api_view(["GET"])
def sale_pdf(request, pk):
    s = Sale.objects.select_related("cashier", "customer").get(pk=pk)
    lang = request.query_params.get("lang", "en")
    bal = ledger.customer_balance(s.customer) if s.customer_id else None
    return document_response("pdf/invoice.html", dict(s=s, lines=list(s.lines.all()), payments=list(s.payments.all()), balance=bal, lang=lang, doc="invoice"), f"{s.number}")


@api_view(["POST"])
def sale_return(request, pk):
    s = Sale.objects.get(pk=pk)
    r = svc.create_return(s, body(request), request.user)
    return created(dict(id=r.id, number=r.number, total=n(r.total), refund_method=r.refund_method, sale=sale_dict(Sale.objects.get(pk=pk), request.user)))


@api_view(["GET"])
def returns(request):
    qs = SaleReturn.objects.select_related("sale", "user").order_by("-date")
    return paginate(request, qs, lambda r: dict(id=r.id, number=r.number, date=r.date, sale=r.sale.number, sale_id=r.sale_id, customer=r.sale.customer_name,
                                                total=n(r.total), refund_method=r.refund_method, reason=r.reason, user=r.user.display_name))


# ---- Shifts -------------------------------------------------------------------------------

def shift_json(s):
    d = svc.shift_summary(s)
    return {k: ({kk: n(vv) for kk, vv in v.items()} if isinstance(v, dict) else n(v)) for k, v in d.items()}


@api_view(["GET"])
def shift_current(request):
    loc = Location.objects.filter(pk=request.query_params.get("location")).first() if request.query_params.get("location") else None
    from ..services import stock
    loc = loc or stock.default_location()
    s = svc.open_shift_for(request.user, loc) if loc else None
    return Response(shift_json(s) if s else None)


@api_view(["POST"])
def shift_open(request):
    d = body(request)
    from ..services import stock
    loc = Location.objects.filter(pk=d.get("location")).first() if d.get("location") else stock.default_location()
    s = svc.open_shift(request.user, loc, d.get("opening_float") or 0)
    return created(shift_json(s))


@api_view(["POST"])
def shift_close(request, pk):
    d = body(request)
    s = svc.close_shift(Shift.objects.get(pk=pk), request.user, d.get("counted_cash"), d.get("note") or "")
    return Response(shift_json(s))


@api_view(["GET"])
def shifts(request):
    qs = Shift.objects.select_related("user").order_by("-opened_at")
    if not can(request.user, "reports"):
        qs = qs.filter(user=request.user)
    d = parse_date(request.query_params.get("date"))
    if d:
        qs = qs.filter(opened_at__range=(reports.day_start(d), reports.day_end(d)))
    return paginate(request, qs, shift_json)


# ---- Quotations ---------------------------------------------------------------------------

@api_view(["GET", "POST"])
def quotations(request):
    if request.method == "POST":
        q = svc.save_quotation(body(request), request.user)
        return created(quotation_dict(q))
    qs = Quotation.objects.select_related("user").prefetch_related("lines").order_by("-date")
    # expire on read
    Quotation.objects.filter(status__in=("draft", "sent"), valid_until__lt=local_now().date()).update(status="expired")
    p = request.query_params
    if p.get("status"):
        qs = qs.filter(status=p["status"])
    if p.get("search"):
        t = p["search"].strip()
        qs = qs.filter(Q(number__icontains=t) | Q(customer_name__icontains=t) | Q(site__icontains=t))
    return paginate(request, qs, lambda q: quotation_dict(q, full=False))


@api_view(["GET", "PUT"])
def quotation_detail(request, pk):
    q = Quotation.objects.get(pk=pk)
    if request.method == "PUT":
        q = svc.save_quotation(body(request), request.user, quotation=q)
    return Response(quotation_dict(q))


@api_view(["POST"])
def quotation_status(request, pk):
    require(request.user, "quotations")
    q = Quotation.objects.get(pk=pk)
    st = body(request).get("status")
    if st not in ("draft", "sent", "accepted", "cancelled"):
        raise BusinessError("Unsupported status.", "bad_status")
    if q.status == "converted":
        raise BusinessError("Converted quotations cannot change status.", "locked")
    q.status = st
    q.save(update_fields=["status"])
    audit(request.user, "quotation_status", q, status=st)
    return Response(quotation_dict(q))


@api_view(["POST"])
def quotation_convert(request, pk):
    q = Quotation.objects.get(pk=pk)
    if q.valid_until < local_now().date() and not body(request).get("ignore_expiry"):
        raise BusinessError("This quotation has expired. Prices may have changed; re-quote or confirm to continue.", "expired")
    s = svc.convert_quotation(q, body(request), request.user)
    return created(sale_dict(s, request.user))


@api_view(["GET"])
def quotation_pdf(request, pk):
    q = Quotation.objects.select_related("user", "customer").get(pk=pk)
    lang = request.query_params.get("lang", "en")
    return document_response("pdf/invoice.html", dict(s=q, lines=list(q.lines.all()), payments=[], balance=None, lang=lang, doc="quotation"), f"{q.number}")


@api_view(["GET"])
def ready_mixes(request):
    qs = MixJob.objects.filter(status="ready").select_related("base_sku", "base_sku__product").order_by("-date")
    return Response([dict(id=m.id, number=m.number, shade_label=m.shade_label, preview_hex=m.preview_hex, customer_name=m.customer_name, customer=m.customer_id,
                          base_en=f"{m.base_sku.product.name_en} {m.base_sku.pack_label_en}", base_ur=f"{m.base_sku.product.name_ur} {m.base_sku.pack_label_ur}",
                          price=n(m.suggested_price), date=m.date) for m in qs])
