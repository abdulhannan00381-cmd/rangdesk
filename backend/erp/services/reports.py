"""Read-only reporting. Revenue figures come from invoices; profit, P&L and balances come from the ledger,
so dashboard, reports and accounts always agree."""
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce, TruncDate, TruncMonth
from django.utils import timezone

from ..models import (
    SKU, Category, Customer, CustomerReceipt, JournalLine, Payment, Sale, SaleLine, SaleReturn, StockLevel, Supplier,
)
from . import ledger
from .common import ZERO, local_now

DEC = DecimalField(max_digits=18, decimal_places=4)


def day_start(d):
    return timezone.make_aware(datetime.combine(d, time.min))


def day_end(d):
    return timezone.make_aware(datetime.combine(d, time.max))


def period_range(period, today=None):
    today = today or local_now().date()
    if period == "today":
        return today, today, today - timedelta(days=1), today - timedelta(days=1)
    if period == "year":
        start = today.replace(month=1, day=1)
        prev_start = start.replace(year=start.year - 1)
        prev_end = today.replace(year=today.year - 1, day=28) if (today.month == 2 and today.day == 29) else today.replace(year=today.year - 1)
        return start, today, prev_start, prev_end
    start = today.replace(day=1)
    prev_end = start - timedelta(days=1)
    prev_start = prev_end.replace(day=1)
    prev_same = min(today.day, prev_end.day)
    return start, today, prev_start, prev_start.replace(day=prev_same)


def sales_totals(d1, d2):
    a, b = day_start(d1), day_end(d2)
    s = Sale.objects.filter(date__range=(a, b)).aggregate(
        gross=Coalesce(Sum("subtotal"), ZERO), disc=Coalesce(Sum("discount_total"), ZERO), tax=Coalesce(Sum("tax_total"), ZERO),
        total=Coalesce(Sum("total"), ZERO), credit=Coalesce(Sum("credit_amount"), ZERO), cost=Coalesce(Sum("cost_total"), ZERO), n=Count("id"))
    r = SaleReturn.objects.filter(date__range=(a, b)).aggregate(t=Coalesce(Sum("total"), ZERO), tax=Coalesce(Sum("tax_total"), ZERO), cost=Coalesce(Sum("cost_total"), ZERO))
    pnl = ledger.profit_and_loss(a, b)
    collected = (Payment.objects.filter(sale__date__range=(a, b)).aggregate(t=Coalesce(Sum("amount"), ZERO))["t"]
                 + CustomerReceipt.objects.filter(date__range=(a, b)).aggregate(t=Coalesce(Sum("amount"), ZERO))["t"])
    net_rev = pnl["net_revenue"]
    return dict(invoices=s["n"], gross_sales=s["gross"], discounts=s["disc"], returns=r["t"] - r["tax"], tax=s["tax"] - r["tax"],
                net_revenue=net_rev, credit_sales=s["credit"], collected=collected, cogs=pnl["cogs"], gross_profit=pnl["gross_profit"],
                expenses=pnl["expense_total"], net_profit=pnl["net_profit"], avg_bill=(s["total"] / s["n"]).quantize(Decimal("1")) if s["n"] else ZERO)


def monthly_series(year):
    start, end = day_start(datetime(year, 1, 1).date()), day_end(datetime(year, 12, 31).date())
    months = [dict(month=m, revenue=ZERO, collected=ZERO, gross_profit=ZERO, net_profit=ZERO, expenses=ZERO, invoices=0) for m in range(1, 13)]
    lines = (JournalLine.objects.filter(entry__date__range=(start, end))
             .annotate(m=TruncMonth("entry__date")).values("m", "account__code", "account__type")
             .annotate(dr=Coalesce(Sum("debit"), ZERO), cr=Coalesce(Sum("credit"), ZERO)))
    for row in lines:
        i = row["m"].month - 1
        code, typ, net = row["account__code"], row["account__type"], row["cr"] - row["dr"]
        if typ == "income":
            months[i]["revenue"] += net
            months[i]["gross_profit"] += net
            months[i]["net_profit"] += net
        elif typ == "expense":
            if code.startswith("5"):
                months[i]["gross_profit"] += net
            else:
                months[i]["expenses"] -= net
            months[i]["net_profit"] += net
    for row in Payment.objects.filter(sale__date__range=(start, end)).annotate(m=TruncMonth("sale__date")).values("m").annotate(t=Sum("amount")):
        months[row["m"].month - 1]["collected"] += row["t"]
    for row in CustomerReceipt.objects.filter(date__range=(start, end)).annotate(m=TruncMonth("date")).values("m").annotate(t=Sum("amount")):
        months[row["m"].month - 1]["collected"] += row["t"]
    for row in Sale.objects.filter(date__range=(start, end)).annotate(m=TruncMonth("date")).values("m").annotate(n=Count("id")):
        months[row["m"].month - 1]["invoices"] = row["n"]
    return months


def daily_series(d1, d2):
    a, b = day_start(d1), day_end(d2)
    days = {}
    d = d1
    while d <= d2:
        days[d] = dict(date=d, revenue=ZERO, invoices=0)
        d += timedelta(days=1)
    for row in Sale.objects.filter(date__range=(a, b)).annotate(d=TruncDate("date")).values("d").annotate(t=Sum("total"), tax=Sum("tax_total"), n=Count("id")):
        if row["d"] in days:
            days[row["d"]]["revenue"] = row["t"] - row["tax"]
            days[row["d"]]["invoices"] = row["n"]
    return list(days.values())


def line_net():
    return ExpressionWrapper(F("line_total") * (F("qty") - F("returned_qty")) / F("qty"), output_field=DEC)


def by_category(d1, d2):
    a, b = day_start(d1), day_end(d2)
    rows = (SaleLine.objects.filter(sale__date__range=(a, b)).values("sku__product__category").annotate(
        revenue=Coalesce(Sum(line_net()), ZERO, output_field=DEC),
        cost=Coalesce(Sum(ExpressionWrapper((F("qty") - F("returned_qty")) * F("unit_cost"), output_field=DEC)), ZERO, output_field=DEC)))
    cats = {c.id: c for c in Category.objects.all()}
    out = []
    for r in rows:
        c = cats.get(r["sku__product__category"])
        if c:
            out.append(dict(id=c.id, code=c.code, name_en=c.name_en, name_ur=c.name_ur, revenue=r["revenue"].quantize(Decimal("1")),
                            profit=(r["revenue"] - r["cost"]).quantize(Decimal("1"))))
    return sorted(out, key=lambda x: -x["revenue"])


def best_sellers(d1, d2, limit=8):
    a, b = day_start(d1), day_end(d2)
    rows = (SaleLine.objects.filter(sale__date__range=(a, b)).values("sku").annotate(
        units=Coalesce(Sum(F("qty") - F("returned_qty")), ZERO, output_field=DEC), revenue=Coalesce(Sum(line_net()), ZERO, output_field=DEC))
            .order_by("-revenue")[:limit])
    skus = {s.id: s for s in SKU.objects.filter(id__in=[r["sku"] for r in rows]).select_related("product")}
    return [dict(sku=r["sku"], code=skus[r["sku"]].sku, name_en=f"{skus[r['sku']].product.name_en} {skus[r['sku']].shade_name_en}".strip(),
                 name_ur=f"{skus[r['sku']].product.name_ur} {skus[r['sku']].shade_name_ur}".strip(), pack_en=skus[r["sku"]].pack_label_en,
                 pack_ur=skus[r["sku"]].pack_label_ur, swatch=skus[r["sku"]].swatch_hex, qty=r["units"].normalize(), revenue=r["revenue"].quantize(Decimal("1")))
            for r in rows]


def by_method(d1, d2):
    a, b = day_start(d1), day_end(d2)
    out = defaultdict(lambda: ZERO)
    for r in Payment.objects.filter(sale__date__range=(a, b)).values("method").annotate(t=Sum("amount")):
        out[r["method"]] += r["t"]
    for r in CustomerReceipt.objects.filter(date__range=(a, b)).values("method").annotate(t=Sum("amount")):
        out[r["method"]] += r["t"]
    credit = Sale.objects.filter(date__range=(a, b)).aggregate(t=Coalesce(Sum("credit_amount"), ZERO))["t"]
    rows = [dict(method=m, amount=out[m]) for m in ("cash", "bank", "card", "jazzcash", "easypaisa")]
    rows.append(dict(method="udhaar", amount=credit))
    return rows


def by_cashier(d1, d2):
    a, b = day_start(d1), day_end(d2)
    return [dict(user=r["cashier__username"], name=(f"{r['cashier__first_name']} {r['cashier__last_name']}".strip() or r["cashier__username"]),
                 invoices=r["n"], total=r["t"])
            for r in Sale.objects.filter(date__range=(a, b)).values("cashier__username", "cashier__first_name", "cashier__last_name")
            .annotate(n=Count("id"), t=Sum("total")).order_by("-t")]


def by_product(d1, d2):
    return best_sellers(d1, d2, limit=500)


def low_stock(limit=None):
    levels = defaultdict(lambda: ZERO)
    for r in StockLevel.objects.values("sku").annotate(q=Sum("qty")):
        levels[r["sku"]] = r["q"]
    out = []
    for s in SKU.objects.filter(is_active=True).select_related("product"):
        q = levels[s.id]
        if s.reorder_level > 0 and q <= s.reorder_level:
            out.append(dict(sku=s.id, code=s.sku, name_en=f"{s.product.name_en} {s.shade_name_en}".strip(), name_ur=f"{s.product.name_ur} {s.shade_name_ur}".strip(),
                            pack_en=s.pack_label_en, pack_ur=s.pack_label_ur, swatch=s.swatch_hex, qty=q.normalize(), reorder_level=s.reorder_level.normalize(),
                            status="out" if q <= 0 else "low"))
    out.sort(key=lambda r: (r["status"] != "out", r["qty"] / (r["reorder_level"] or 1)))
    return out[:limit] if limit else out


def stock_valuation():
    levels = defaultdict(lambda: ZERO)
    for r in StockLevel.objects.values("sku").annotate(q=Sum("qty")):
        levels[r["sku"]] = r["q"]
    rows, total = [], ZERO
    for s in SKU.objects.filter(is_active=True).select_related("product", "product__category"):
        q = levels[s.id]
        v = s.stock_value
        total += v
        rows.append(dict(sku=s.id, code=s.sku, name_en=f"{s.product.name_en} {s.shade_name_en} {s.pack_label_en}".strip(), category=s.product.category.name_en,
                         qty=q.normalize(), avg_cost=s.avg_cost.quantize(Decimal("0.01")), value=v, retail_value=(q * s.sale_price).quantize(Decimal("0.01"))))
    ledger_value = ledger.account_balances().get(ledger.INVENTORY, (ZERO, ZERO))
    return dict(rows=rows, total=total, ledger_inventory=ledger_value[0] - ledger_value[1])


def _ageing(open_items, today):
    buckets = {"0_30": ZERO, "31_60": ZERO, "61_90": ZERO, "90_plus": ZERO}
    oldest = None
    for d, amt in open_items:
        age = (today - timezone.localtime(d).date()).days
        oldest = age if oldest is None else max(oldest, age)
        key = "0_30" if age <= 30 else "31_60" if age <= 60 else "61_90" if age <= 90 else "90_plus"
        buckets[key] += amt
    return buckets, oldest


def open_items(lines, balance):
    """FIFO: payments clear the oldest charges, so the open balance is made of the newest charges."""
    items, left = [], balance
    for date, amt in sorted(lines, key=lambda x: x[0], reverse=True):
        if left <= 0:
            break
        take = min(amt, left)
        items.append((date, take))
        left -= take
    return items


def receivables(today=None):
    today = today or local_now().date()
    per = defaultdict(list)
    bal = defaultdict(lambda: ZERO)
    for l in JournalLine.objects.filter(account__code=ledger.AR, customer__isnull=False).select_related("entry").only("customer_id", "debit", "credit", "entry__date"):
        bal[l.customer_id] += l.debit - l.credit
        if l.debit > 0:
            per[l.customer_id].append((l.entry.date, l.debit))
    customers = {c.id: c for c in Customer.objects.filter(id__in=list(bal))}
    rows = []
    totals = {"0_30": ZERO, "31_60": ZERO, "61_90": ZERO, "90_plus": ZERO}
    for cid, b in bal.items():
        if b <= 0:
            continue
        items = open_items(per[cid], b)
        buckets, oldest = _ageing(items, today)
        for k in totals:
            totals[k] += buckets[k]
        c = customers[cid]
        overdue = sum((amt for d, amt in items if (today - timezone.localtime(d).date()).days > c.payment_terms_days), ZERO)
        rows.append(dict(customer=cid, name_en=c.name_en, name_ur=c.name_ur, phone=c.phone, balance=b, credit_limit=c.credit_limit, oldest_days=oldest,
                         terms=c.payment_terms_days, overdue=overdue, **buckets))
    rows.sort(key=lambda r: -r["balance"])
    return dict(rows=rows, buckets=totals, total=sum(r["balance"] for r in rows), overdue=sum(r["overdue"] for r in rows))


def payables(today=None):
    today = today or local_now().date()
    per = defaultdict(list)
    bal = defaultdict(lambda: ZERO)
    for l in JournalLine.objects.filter(account__code=ledger.AP, supplier__isnull=False).select_related("entry").only("supplier_id", "debit", "credit", "entry__date"):
        bal[l.supplier_id] += l.credit - l.debit
        if l.credit > 0:
            per[l.supplier_id].append((l.entry.date, l.credit))
    suppliers = {s.id: s for s in Supplier.objects.filter(id__in=list(bal))}
    rows = []
    for sid, b in bal.items():
        if b <= 0:
            continue
        buckets, oldest = _ageing(open_items(per[sid], b), today)
        s = suppliers[sid]
        rows.append(dict(supplier=sid, name=s.name, name_ur=s.name_ur, balance=b, oldest_days=oldest, terms=s.payment_terms_days, **buckets))
    rows.sort(key=lambda r: -r["balance"])
    grni = ledger.account_balances().get(ledger.GRNI, (ZERO, ZERO))
    return dict(rows=rows, total=sum(r["balance"] for r in rows), unbilled_goods=grni[1] - grni[0])


def party_ledger(customer=None, supplier=None):
    q = Q(customer=customer, account__code=ledger.AR) if customer else Q(supplier=supplier, account__code=ledger.AP)
    rows, run = [], ZERO
    for l in JournalLine.objects.filter(q).select_related("entry").order_by("entry__date", "entry__id"):
        delta = (l.debit - l.credit) if customer else (l.credit - l.debit)
        run += delta
        rows.append(dict(id=l.id, date=l.entry.date, entry=l.entry.number, source_type=l.entry.source_type, source_id=l.entry.source_id,
                         source_no=l.entry.source_no, memo=l.entry.memo, debit=l.debit, credit=l.credit, balance=run))
    return rows


def dashboard(period="month"):
    d1, d2, p1, p2 = period_range(period)
    cur, prev = sales_totals(d1, d2), sales_totals(p1, p2)
    today = local_now().date()
    rec = receivables(today)
    pay = payables(today)

    def delta(k):
        a, b = cur[k], prev[k]
        return round(float((Decimal(a) - Decimal(b)) / abs(Decimal(b)) * 100), 1) if b else None

    spark_days = daily_series(today - timedelta(days=13), today)
    recent = list(Sale.objects.select_related("cashier").order_by("-date", "-id")[:8])
    return dict(
        period=period, date_from=d1, date_to=d2, compare_from=p1, compare_to=p2,
        kpis=dict(net_revenue=cur["net_revenue"], gross_profit=cur["gross_profit"], net_profit=cur["net_profit"], collected=cur["collected"],
                  invoices=cur["invoices"], avg_bill=cur["avg_bill"], credit_sales=cur["credit_sales"], expenses=cur["expenses"],
                  receivables=rec["total"], overdue=rec["overdue"], payables=pay["total"],
                  gross_margin=float((cur["gross_profit"] / cur["net_revenue"] * 100).quantize(Decimal("0.1"))) if cur["net_revenue"] else 0,
                  delta=dict(net_revenue=delta("net_revenue"), gross_profit=delta("gross_profit"), net_profit=delta("net_profit"), collected=delta("collected"),
                             invoices=delta("invoices"))),
        spark=[dict(date=d["date"], revenue=d["revenue"]) for d in spark_days],
        months=monthly_series(today.year), year=today.year,
        categories=by_category(d1, d2), methods=by_method(d1, d2), best_sellers=best_sellers(d1, d2, 6), low_stock=low_stock(6),
        low_stock_count=len(low_stock()), ageing=rec["buckets"], top_debtors=rec["rows"][:5],
        recent=[dict(id=s.id, number=s.number, date=s.date, customer=s.customer_name, total=s.total, credit=s.credit_amount, cashier=s.cashier.display_name,
                     status="returned" if s.returned_total >= s.total and s.total else "partial_return" if s.returned_total else "credit" if s.credit_amount else "paid")
                for s in recent],
    )
