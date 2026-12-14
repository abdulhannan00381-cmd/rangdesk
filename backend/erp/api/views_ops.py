"""Purchasing, suppliers, tinting, accounts, reports and dashboard endpoints."""
from datetime import timedelta

from django.db.models import Q
from rest_framework.decorators import api_view
from rest_framework.response import Response

from ..models import (
    Account, Expense, GoodsReceipt, JournalEntry, MixJob, PurchaseOrder, PurchaseReturn, Recipe, Supplier, SupplierBill, SupplierPayment,
)
from ..services import accounts as acc_svc
from ..services import ledger, purchasing, reports, tinting
from ..services.common import BusinessError, D, audit, can, local_now, require
from .base import body, created, export, jsonable, paginate, parse_date
from .serial import journal_dict, n, supplier_dict

# ---- Suppliers ----------------------------------------------------------------------------


@api_view(["GET", "POST"])
def suppliers(request):
    if request.method == "POST":
        require(request.user, "purchase_order")
        d = body(request)
        if not (d.get("name") or "").strip():
            raise BusinessError("Supplier name is required.", "required")
        s = Supplier.objects.create(name=d["name"].strip(), name_ur=d.get("name_ur", ""), phone=d.get("phone", ""), address=d.get("address", ""),
                                    payment_terms_days=int(d.get("payment_terms_days") or 30))
        if D(d.get("opening_balance")):
            require(request.user, "journals")
            acc_svc.opening_supplier_balance(s, D(d["opening_balance"]), request.user)
        audit(request.user, "supplier_created", s)
        return created(supplier_dict(s, ledger.supplier_balance(s)))
    pay = {r["supplier"]: r for r in reports.payables()["rows"]}
    rows = []
    for s in Supplier.objects.filter(is_active=True).order_by("name"):
        d = supplier_dict(s, pay[s.id]["balance"] if s.id in pay else 0)
        d["oldest_days"] = pay[s.id]["oldest_days"] if s.id in pay else None
        rows.append(d)
    return Response(rows)


@api_view(["GET"])
def supplier_ledger(request, pk):
    s = Supplier.objects.get(pk=pk)
    rows = reports.party_ledger(supplier=s)
    resp = export(request, f"supplier-{s.id}", [("date", "Date"), ("source_no", "Ref"), ("memo", "Details"), ("debit", "Paid / returned"), ("credit", "Billed"),
                                                ("balance", "Balance")], rows, title=f"Supplier ledger · {s.name}")
    return resp or Response(jsonable(rows))


# ---- Purchasing ---------------------------------------------------------------------------

def po_dict(po, full=True):
    d = dict(id=po.id, number=po.number, date=po.date, supplier=po.supplier_id, supplier_name=po.supplier.name, location=po.location_id,
             expected_date=po.expected_date, status=po.status, total=n(po.total), note=po.note, user=po.user.display_name)
    grns = list(po.receipts.all())
    bills = {b.id: b for g in grns for b in g.bills.all()}
    d["received"] = bool(grns)
    d["billed"] = bool(grns) and all(g.billed for g in grns)
    d["paid"] = bool(bills) and all(b.paid >= b.total for b in bills.values())
    if full:
        d["lines"] = [dict(id=l.id, sku=l.sku_id, code=l.sku.sku, name_en=f"{l.sku.product.name_en} {l.sku.shade_name_en} {l.sku.pack_label_en}".strip(),
                           name_ur=f"{l.sku.product.name_ur} {l.sku.shade_name_ur} {l.sku.pack_label_ur}".strip(), swatch=l.sku.swatch_hex,
                           ordered=n(l.qty_ordered.normalize()), received=n(l.qty_received.normalize()), pending=n((l.qty_ordered - l.qty_received).normalize()),
                           unit_cost=n(l.unit_cost.quantize(D("0.01"))), track_lot=l.sku.track_lot)
                      for l in po.lines.select_related("sku", "sku__product")]
        d["receipts"] = [grn_dict(g, full=False) for g in grns]
        d["bills"] = [bill_dict(b) for b in bills.values()]
    return d


@api_view(["GET", "POST"])
def purchase_orders(request):
    if request.method == "POST":
        return created(po_dict(purchasing.save_po(body(request), request.user)))
    qs = PurchaseOrder.objects.select_related("supplier", "user").prefetch_related("receipts__bills").order_by("-date")
    if request.query_params.get("status"):
        qs = qs.filter(status__in=request.query_params["status"].split(","))
    return paginate(request, qs, lambda p: po_dict(p, full=False))


@api_view(["GET", "PUT"])
def purchase_order_detail(request, pk):
    po = PurchaseOrder.objects.select_related("supplier", "user").get(pk=pk)
    if request.method == "PUT":
        po = purchasing.save_po(body(request), request.user, po=po)
    return Response(po_dict(po))


@api_view(["POST"])
def purchase_order_cancel(request, pk):
    require(request.user, "purchase_order")
    po = PurchaseOrder.objects.get(pk=pk)
    if po.receipts.exists():
        raise BusinessError("Goods were already received on this PO.", "locked")
    po.status = "cancelled"
    po.save(update_fields=["status"])
    audit(request.user, "po_cancelled", po)
    return Response(po_dict(po))


def grn_dict(g, full=True):
    d = dict(id=g.id, number=g.number, date=g.date, supplier=g.supplier_id, supplier_name=g.supplier.name, po=g.po.number if g.po_id else None,
             total=n(g.total), billed=g.billed, supplier_ref=g.supplier_ref, user=g.user.display_name)
    if full:
        d["lines"] = [dict(sku=l.sku_id, code=l.sku.sku, name_en=f"{l.sku.product.name_en} {l.sku.shade_name_en} {l.sku.pack_label_en}".strip(),
                           qty=n(l.qty.normalize()), unit_cost=n(l.unit_cost.quantize(D("0.01"))), lot_no=l.lot_no, expiry=l.expiry)
                      for l in g.lines.select_related("sku", "sku__product")]
    return d


@api_view(["GET", "POST"])
def grns(request):
    if request.method == "POST":
        return created(grn_dict(purchasing.receive_goods(body(request), request.user)))
    qs = GoodsReceipt.objects.select_related("supplier", "po", "user").order_by("-date")
    if request.query_params.get("supplier"):
        qs = qs.filter(supplier_id=request.query_params["supplier"])
    if request.query_params.get("unbilled") == "1":
        qs = qs.filter(billed=False)
    return paginate(request, qs, grn_dict)


def bill_dict(b):
    return dict(id=b.id, number=b.number, supplier=b.supplier_id, supplier_name=b.supplier.name, supplier_invoice_no=b.supplier_invoice_no, date=b.date,
                due_date=b.due_date, goods_amount=n(b.goods_amount), other_charges=n(b.other_charges), total=n(b.total), paid=n(b.paid),
                open=n(b.total - b.paid), grns=[g.number for g in b.grns.all()], status="paid" if b.paid >= b.total else "partial" if b.paid else "open")


@api_view(["GET", "POST"])
def bills(request):
    if request.method == "POST":
        return created(bill_dict(purchasing.create_bill(body(request), request.user)))
    qs = SupplierBill.objects.select_related("supplier").prefetch_related("grns").order_by("-date")
    if request.query_params.get("supplier"):
        qs = qs.filter(supplier_id=request.query_params["supplier"])
    if request.query_params.get("open") == "1":
        qs = [b for b in qs if b.paid < b.total]
        return Response([bill_dict(b) for b in qs])
    return paginate(request, qs, bill_dict)


@api_view(["GET", "POST"])
def supplier_payments(request):
    if request.method == "POST":
        p = purchasing.pay_supplier(body(request), request.user)
        return created(dict(id=p.id, number=p.number, amount=n(p.amount)))
    qs = SupplierPayment.objects.select_related("supplier", "bill").order_by("-date")
    return paginate(request, qs, lambda p: dict(id=p.id, number=p.number, date=p.date, supplier_name=p.supplier.name, bill=p.bill.number if p.bill_id else None,
                                                amount=n(p.amount), method=p.method, reference=p.reference))


@api_view(["GET", "POST"])
def purchase_returns(request):
    if request.method == "POST":
        r = purchasing.purchase_return(body(request), request.user)
        return created(dict(id=r.id, number=r.number, total=n(r.total)))
    qs = PurchaseReturn.objects.select_related("supplier").order_by("-date")
    return paginate(request, qs, lambda r: dict(id=r.id, number=r.number, date=r.date, supplier_name=r.supplier.name, total=n(r.total), reason=r.reason))


@api_view(["GET"])
def reorder(request):
    return Response(jsonable(purchasing.reorder_suggestions()))


# ---- Tinting ------------------------------------------------------------------------------

def recipe_dict(r):
    return dict(id=r.id, code=r.code, version=r.version, name_en=r.name_en, name_ur=r.name_ur, base_product=r.base_product_id,
                base_en=r.base_product.name_en, base_ur=r.base_product.name_ur, customer=r.customer_id, customer_name=r.customer.name_en if r.customer_id else "",
                preview_hex=r.preview_hex, note=r.note, is_current=r.is_current, created_by=r.created_by.display_name, created_at=r.created_at,
                lines=[dict(colorant=l.colorant_id, code=l.colorant.sku, name_en=l.colorant.shade_name_en or l.colorant.product.name_en,
                            name_ur=l.colorant.shade_name_ur or l.colorant.product.name_ur, swatch=l.colorant.swatch_hex, ml_per_litre=n(l.ml_per_litre))
                       for l in r.lines.select_related("colorant", "colorant__product")],
                uses=r.jobs.count())


@api_view(["GET", "POST"])
def recipes(request):
    if request.method == "POST":
        return created(recipe_dict(tinting.save_recipe(body(request), request.user)))
    qs = Recipe.objects.select_related("base_product", "customer", "created_by")
    if request.query_params.get("all") != "1":
        qs = qs.filter(is_current=True)
    if request.query_params.get("code"):
        qs = Recipe.objects.filter(code=request.query_params["code"]).select_related("base_product", "customer", "created_by").order_by("-version")
    if request.query_params.get("search"):
        t = request.query_params["search"]
        qs = qs.filter(Q(name_en__icontains=t) | Q(name_ur__icontains=t) | Q(customer__name_en__icontains=t) | Q(code__icontains=t))
    return Response([recipe_dict(r) for r in qs])


@api_view(["PUT"])
def recipe_new_version(request, pk):
    prev = Recipe.objects.get(pk=pk)
    return Response(recipe_dict(tinting.save_recipe(body(request), request.user, previous=prev)))


def mix_dict(m):
    return dict(id=m.id, number=m.number, date=m.date, base_sku=m.base_sku_id, base_en=f"{m.base_sku.product.name_en} {m.base_sku.pack_label_en}",
                base_ur=f"{m.base_sku.product.name_ur} {m.base_sku.pack_label_ur}", base_qty=n(m.base_qty.normalize()), recipe=m.recipe_label,
                customer_name=m.customer_name, shade_label=m.shade_label, preview_hex=m.preview_hex, status=m.status, price=n(m.suggested_price),
                operator=m.operator.display_name, note=m.note,
                lines=[dict(code=l.colorant.sku, name_en=l.colorant.shade_name_en, name_ur=l.colorant.shade_name_ur, swatch=l.colorant.swatch_hex, ml=n(l.ml))
                       for l in m.lines.select_related("colorant")],
                sale=getattr(getattr(m, "sale_line", None), "sale", None) and m.sale_line.sale.number)


@api_view(["GET", "POST"])
def mix_jobs(request):
    if request.method == "POST":
        return created(mix_dict(tinting.post_mix(body(request), request.user)))
    qs = MixJob.objects.select_related("base_sku", "base_sku__product", "operator").order_by("-date")
    if request.query_params.get("status"):
        qs = qs.filter(status=request.query_params["status"])
    return paginate(request, qs, mix_dict)


@api_view(["POST"])
def mix_write_off(request, pk):
    return Response(mix_dict(tinting.write_off_mix(MixJob.objects.get(pk=pk), request.user, body(request).get("reason") or "")))


# ---- Accounts -----------------------------------------------------------------------------

@api_view(["GET", "POST"])
def chart(request):
    if request.method == "POST":
        require(request.user, "journals")
        d = body(request)
        code = (d.get("code") or "").strip()
        if not code.startswith("6") or not code.isdigit() or Account.objects.filter(code=code).exists():
            raise BusinessError("New expense categories need an unused 4-digit code starting with 6.", "bad_code")
        a = Account.objects.create(code=code, name_en=(d.get("name_en") or "").strip() or code, name_ur=d.get("name_ur") or "", type="expense", is_expense_category=True)
        return created(dict(id=a.id, code=a.code, name_en=a.name_en, name_ur=a.name_ur, type=a.type))
    bals = ledger.account_balances()
    out = []
    for a in Account.objects.filter(is_active=True):
        dr, cr = bals.get(a.code, (D(0), D(0)))
        out.append(dict(id=a.id, code=a.code, name_en=a.name_en, name_ur=a.name_ur, type=a.type, is_expense_category=a.is_expense_category,
                        balance=n(dr - cr if a.type in ("asset", "expense") else cr - dr)))
    return Response(out)


@api_view(["GET", "POST"])
def journals(request):
    if request.method == "POST":
        return created(journal_dict(acc_svc.manual_journal(body(request), request.user)))
    if not (can(request.user, "reports") or can(request.user, "journals")):
        raise BusinessError("You do not have permission for this action.", "forbidden", status=403)
    qs = JournalEntry.objects.select_related("created_by", "reversal_of").prefetch_related("lines").order_by("-date", "-id")
    q = request.query_params
    if q.get("source_type"):
        qs = qs.filter(source_type=q["source_type"])
    if q.get("search"):
        t = q["search"]
        qs = qs.filter(Q(number__icontains=t) | Q(memo__icontains=t) | Q(source_no__icontains=t))
    if q.get("account"):
        qs = qs.filter(lines__account__code=q["account"]).distinct()
    return paginate(request, qs, journal_dict)


@api_view(["POST"])
def journal_reverse(request, pk):
    require(request.user, "journals")
    e = JournalEntry.objects.get(pk=pk)
    if e.source_type not in ("manual", "drawing", "transfer", "expense"):
        raise BusinessError("System entries are corrected from their own screens (return, credit note, stock count).", "system_entry")
    return created(journal_dict(ledger.reverse(e, request.user, memo=body(request).get("memo"))))


@api_view(["GET", "POST"])
def expenses(request):
    if request.method == "POST":
        e = acc_svc.record_expense(body(request), request.user)
        return created(dict(id=e.id, number=e.number, amount=n(e.amount)))
    require(request.user, "expenses")
    qs = Expense.objects.select_related("category", "user").order_by("-date")
    return paginate(request, qs, lambda e: dict(id=e.id, number=e.number, date=e.date, category=e.category.name_en, category_ur=e.category.name_ur,
                                                amount=n(e.amount), method=e.method, memo=e.memo, user=e.user.display_name if e.user else ""))


@api_view(["POST"])
def drawing(request):
    return created(journal_dict(acc_svc.owner_drawing(body(request), request.user)))


@api_view(["POST"])
def money_transfer(request):
    return created(journal_dict(acc_svc.transfer_money(body(request), request.user)))


# ---- Reports ------------------------------------------------------------------------------

def _range(request, default="month"):
    q = request.query_params
    d1, d2 = parse_date(q.get("from")), parse_date(q.get("to"))
    if not d1 or not d2:
        a, b, _, _ = reports.period_range(q.get("period") or default)
        d1, d2 = d1 or a, d2 or b
    if d2 < d1:
        raise BusinessError("End date is before start date.", "bad_range")
    return d1, d2


@api_view(["GET"])
def dashboard(request):
    period = request.query_params.get("period") or "month"
    data = reports.dashboard(period if period in ("today", "month", "year") else "month")
    if not can(request.user, "view_cost"):
        data["kpis"]["gross_profit"] = data["kpis"]["net_profit"] = None
        for m in data["months"]:
            m["gross_profit"] = m["net_profit"] = None
        for c in data["categories"]:
            c["profit"] = None
    return Response(jsonable(data))


@api_view(["GET"])
def report_pnl(request):
    require(request.user, "reports")
    d1, d2 = _range(request)
    p = reports.ledger.profit_and_loss(reports.day_start(d1), reports.day_end(d2))
    rows = ([dict(item="Gross sales", amount=p["gross_sales"]), dict(item="Less: returns", amount=-p["returns"]), dict(item="Less: discounts", amount=-p["discounts"]),
             dict(item="Net revenue", amount=p["net_revenue"])]
            + [dict(item=f"Less: {c['name_en']}", amount=-c["amount"]) for c in p["cost_of_sales"]] + [dict(item="Gross profit", amount=p["gross_profit"])]
            + [dict(item=f"Less: {e['name_en']}", amount=-e["amount"]) for e in p["expenses"]] + [dict(item="Net profit", amount=p["net_profit"])])
    resp = export(request, "profit-and-loss", [("item", "Item"), ("amount", "Amount (Rs)")], rows, title="Profit & loss", subtitle=f"{d1} to {d2}")
    return resp or Response(jsonable(dict(date_from=d1, date_to=d2, **p)))


@api_view(["GET"])
def report_trial_balance(request):
    require(request.user, "reports")
    as_of = parse_date(request.query_params.get("as_of"), local_now().date())
    tb = ledger.trial_balance(reports.day_end(as_of))
    resp = export(request, "trial-balance", [("code", "Code"), ("name_en", "Account"), ("debit", "Debit"), ("credit", "Credit")], tb["rows"],
                  title="Trial balance", subtitle=f"as of {as_of}", totals={"name_en": "Total", "debit": tb["total_debit"], "credit": tb["total_credit"]})
    return resp or Response(jsonable(dict(as_of=as_of, **tb)))


@api_view(["GET"])
def report_balance_sheet(request):
    require(request.user, "reports")
    as_of = parse_date(request.query_params.get("as_of"), local_now().date())
    return Response(jsonable(dict(as_of=as_of, **ledger.balance_sheet(reports.day_end(as_of)))))


@api_view(["GET"])
def report_sales(request):
    require(request.user, "reports")
    d1, d2 = _range(request)
    group = request.query_params.get("group") or "day"
    if group == "category":
        rows = reports.by_category(d1, d2)
        cols = [("name_en", "Category"), ("revenue", "Net sales"), ("profit", "Gross profit")]
    elif group == "product":
        rows = reports.by_product(d1, d2)
        cols = [("code", "SKU"), ("name_en", "Product"), ("pack_en", "Pack"), ("qty", "Qty"), ("revenue", "Net sales")]
    elif group == "cashier":
        rows = reports.by_cashier(d1, d2)
        cols = [("name", "Cashier"), ("invoices", "Invoices"), ("total", "Total")]
    elif group == "method":
        rows = reports.by_method(d1, d2)
        cols = [("method", "Method"), ("amount", "Amount")]
    else:
        rows = reports.daily_series(d1, d2)
        cols = [("date", "Date"), ("invoices", "Invoices"), ("revenue", "Net sales (ex tax)")]
    resp = export(request, f"sales-by-{group}", cols, rows, title=f"Sales by {group}", subtitle=f"{d1} to {d2}")
    return resp or Response(jsonable(dict(date_from=d1, date_to=d2, group=group, summary=reports.sales_totals(d1, d2), rows=rows)))


@api_view(["GET"])
def report_receivables(request):
    require(request.user, "reports")
    r = reports.receivables()
    resp = export(request, "receivables", [("name_en", "Customer"), ("phone", "Phone"), ("balance", "Balance"), ("0_30", "0-30"), ("31_60", "31-60"),
                                           ("61_90", "61-90"), ("90_plus", "90+"), ("overdue", "Overdue")], r["rows"], title="Receivables ageing",
                  totals={"name_en": "Total", "balance": r["total"], "overdue": r["overdue"], **r["buckets"]})
    return resp or Response(jsonable(r))


@api_view(["GET"])
def report_payables(request):
    if not (can(request.user, "reports") or can(request.user, "supplier_bills")):
        raise BusinessError("You do not have permission for this action.", "forbidden", status=403)
    r = reports.payables()
    resp = export(request, "payables", [("name", "Supplier"), ("balance", "Balance"), ("0_30", "0-30"), ("31_60", "31-60"), ("61_90", "61-90"), ("90_plus", "90+")],
                  r["rows"], title="Supplier payables", totals={"name": "Total", "balance": r["total"]})
    return resp or Response(jsonable(r))


@api_view(["GET"])
def report_shift_close(request):
    from ..models import Shift
    from .views_sales import shift_json
    d = parse_date(request.query_params.get("date"), local_now().date())
    qs = Shift.objects.filter(opened_at__range=(reports.day_start(d), reports.day_end(d))).select_related("user")
    if not can(request.user, "reports"):
        qs = qs.filter(user=request.user)
    return Response(dict(date=d, shifts=[shift_json(s) for s in qs]))


@api_view(["GET"])
def report_tax(request):
    require(request.user, "reports")
    d1, d2 = _range(request)
    s = reports.sales_totals(d1, d2)
    return Response(jsonable(dict(date_from=d1, date_to=d2, taxable_sales=s["net_revenue"], tax_collected=s["tax"],
                                  note="Tax figures use the rate configured in Settings. This is not an FBR filing.")))


@api_view(["GET"])
def report_expenses(request):
    require(request.user, "reports")
    d1, d2 = _range(request)
    p = reports.ledger.profit_and_loss(reports.day_start(d1), reports.day_end(d2))
    rows = p["expenses"]
    resp = export(request, "expenses", [("code", "Code"), ("name_en", "Category"), ("amount", "Amount")], rows, title="Expenses", subtitle=f"{d1} to {d2}",
                  totals={"name_en": "Total", "amount": p["expense_total"]})
    return resp or Response(jsonable(dict(rows=rows, total=p["expense_total"])))


@api_view(["GET"])
def report_dead_stock(request):
    require(request.user, "reports_stock")
    from ..models import SKU, SaleLine
    days = int(request.query_params.get("days") or 90)
    since = local_now() - timedelta(days=days)
    sold = set(SaleLine.objects.filter(sale__date__gte=since).values_list("sku_id", flat=True))
    val = reports.stock_valuation()["rows"]
    rows = [r for r in val if r["sku"] not in sold and r["qty"] > 0]
    resp = export(request, "slow-moving", [("code", "SKU"), ("name_en", "Product"), ("qty", "Qty"), ("value", "Value at cost")], rows,
                  title=f"No sales in {days} days")
    return resp or Response(jsonable(rows))




@api_view(["GET"])
def nav_counts(request):
    from ..models import Quotation
    rec = reports.receivables()
    return Response(dict(low_stock=len(reports.low_stock()), quotes_open=Quotation.objects.filter(status__in=("draft", "sent", "accepted"), valid_until__gte=local_now().date()).count(),
                         khata_overdue=sum(1 for r in rec["rows"] if r["overdue"] > 0), mixes_ready=MixJob.objects.filter(status="ready").count()))
