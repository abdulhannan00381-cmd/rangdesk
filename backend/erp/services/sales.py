"""Point-of-sale posting, khata receipts, returns (credit notes), quotations and shifts."""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.db.models.functions import Coalesce

from ..models import (
    SKU, Customer, CustomerReceipt, Location, MixJob, MovementKind, Payment, Quotation, QuotationLine, Sale, SaleLine, SaleReturn,
    SaleReturnLine, Shift, ShopSettings,
)
from . import ledger, stock
from .common import ZERO, BusinessError, D, audit, can, local_now, money, next_number, require, resolve_approval

METHODS = set(ledger.METHOD_ACCOUNT)


def sku_label(sku, lang="en"):
    p = sku.product
    if lang == "ur":
        parts = [p.name_ur or p.name_en, sku.shade_name_ur or sku.shade_name_en, sku.pack_label_ur or sku.pack_label_en]
    else:
        parts = [p.name_en, sku.shade_name_en, sku.pack_label_en]
    return " · ".join(x for x in parts if x)


def price_cart(raw_lines, *, tier="retail", bill_discount=ZERO, tax_rate=ZERO, user=None, mix_location=None):
    """Validate and price cart lines. Returns (lines, totals). Lines are dicts ready for SaleLine/QuotationLine.
    Cashiers always get the tier price; managers/owners may override unit price. Mix jobs carry an operator price."""
    if not raw_lines:
        raise BusinessError("The bill is empty.", "empty_cart")
    out = []
    for i, raw in enumerate(raw_lines):
        qty = D(raw.get("qty") or (1 if raw.get("mix_job") else None), "qty")
        if qty <= 0:
            raise BusinessError(f"Line {i + 1}: quantity must be more than zero.", "bad_qty")
        mix = None
        if raw.get("mix_job"):
            mix = MixJob.objects.select_related("base_sku__product").filter(pk=raw["mix_job"]).first()
            if not mix:
                raise BusinessError(f"Line {i + 1}: mix job not found.", "not_found")
            sku = mix.base_sku
            qty = Decimal("1")
            price = mix.suggested_price
            if raw.get("unit_price") not in (None, "") and D(raw.get("unit_price")) != price:
                if user is None or can(user, "edit_catalog"):
                    price = D(raw.get("unit_price"), "price")
                else:
                    raise BusinessError("Only a manager can change a price. Use a discount instead.", "price_locked")
        else:
            sku = SKU.objects.select_related("product").filter(pk=raw.get("sku"), is_active=True).first()
            if not sku:
                raise BusinessError(f"Line {i + 1}: product not found or inactive.", "not_found")
            price = sku.price_for(tier)
            if raw.get("unit_price") not in (None, "") and D(raw.get("unit_price")) != price:
                if user is None or can(user, "edit_catalog"):
                    price = D(raw.get("unit_price"), "price")
                else:
                    raise BusinessError("Only a manager can change a price. Use a discount instead.", "price_locked")
        if price < 0:
            raise BusinessError(f"Line {i + 1}: price cannot be negative.", "bad_price")
        gross = money(qty * price)
        disc = money(D(raw.get("discount"), "discount"))
        if disc < 0 or disc > gross:
            raise BusinessError(f"Line {i + 1}: discount must be between 0 and the line amount.", "bad_discount")
        name_en, name_ur = sku_label(sku), sku_label(sku, "ur")
        if mix:
            name_en += f" · tinted {mix.shade_label or mix.number}"
            name_ur += f" · ٹنٹ {mix.shade_label or mix.number}"
        out.append(dict(sku=sku, mix_job=mix, qty=qty, unit_price=price, gross=gross, discount=disc, name_en=name_en, name_ur=name_ur))

    subtotal = sum(l["gross"] for l in out)
    bill_discount = money(bill_discount)
    after_line = subtotal - sum(l["discount"] for l in out)
    if bill_discount < 0 or bill_discount > after_line:
        raise BusinessError("Bill discount must be between 0 and the bill amount.", "bad_discount")
    if bill_discount and after_line:
        remaining = bill_discount
        for idx, l in enumerate(out):
            share = remaining if idx == len(out) - 1 else money(bill_discount * (l["gross"] - l["discount"]) / after_line)
            share = min(share, l["gross"] - l["discount"])
            l["discount"] += share
            remaining -= share
    for l in out:
        l["line_total"] = l["gross"] - l["discount"]
    discount_total = sum(l["discount"] for l in out)
    taxable = subtotal - discount_total
    tax = money(taxable * tax_rate / 100)
    totals = dict(subtotal=subtotal, discount_total=discount_total, tax_rate=tax_rate, tax_total=tax, total=taxable + tax)
    return out, totals


def open_shift_for(user, location):
    return Shift.objects.filter(user=user, location=location, closed_at__isnull=True).order_by("-opened_at").first()


def _check_discount(user, lines, totals, approval):
    limit = ShopSettings.get().cashier_max_discount_pct
    over = any(l["discount"] > money(l["gross"] * limit / 100) for l in lines if l["mix_job"] is None)
    if over and not can(user, "discount_over_limit"):
        return resolve_approval(user, "discount_over_limit", approval)
    return None


@transaction.atomic
def create_sale(data, user, *, when=None, require_shift=True, quotation=None, trust_prices=False):
    """data: {client_ref, customer, customer_name, customer_phone, location, lines[], bill_discount, payments[{method, amount, reference}],
    note, approval{username,password}}. Idempotent on client_ref."""
    require(user, "sell")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref:
        existing = Sale.objects.filter(client_ref=client_ref).first()
        if existing:
            return existing
    cfg = ShopSettings.get()
    when = when or local_now()
    location = Location.objects.filter(pk=data.get("location")).first() if data.get("location") else stock.default_location()
    if not location:
        raise BusinessError("No shop location configured.", "no_location")
    shift = open_shift_for(user, location)
    if require_shift and not shift:
        raise BusinessError("Open a shift before taking sales.", "no_shift")

    customer = None
    if data.get("customer"):
        customer = Customer.objects.select_for_update().filter(pk=data["customer"], is_active=True).first()
        if not customer:
            raise BusinessError("Customer not found.", "not_found")
    tier = customer.price_tier if customer else "retail"
    lines, totals = price_cart(data.get("lines") or [], tier=tier, bill_discount=D(data.get("bill_discount")), tax_rate=cfg.tax_rate, user=None if trust_prices else user)
    approval = data.get("approval")
    discount_approver = _check_discount(user, lines, totals, approval)

    # Payments
    pays = []
    for p in data.get("payments") or []:
        method = p.get("method")
        if method not in METHODS:
            raise BusinessError(f"Unknown payment method: {method}", "bad_method")
        amt = money(D(p.get("amount"), "payment"))
        if amt < 0:
            raise BusinessError("Payment amounts cannot be negative.", "bad_payment")
        if amt:
            pays.append(dict(method=method, amount=amt, reference=(p.get("reference") or "")[:60]))
    total = totals["total"]
    tendered = sum((p["amount"] for p in pays), ZERO)
    change = ZERO
    if tendered > total:
        change = tendered - total
        cash = sum((p["amount"] for p in pays if p["method"] == "cash"), ZERO)
        if cash < change:
            raise BusinessError("Overpayment can only be returned as cash change. Reduce the non-cash amount.", "overpaid")
        left = change
        for p in pays:
            if p["method"] == "cash" and left:
                take = min(left, p["amount"])
                p["amount"] -= take
                left -= take
        pays = [p for p in pays if p["amount"]]
    applied = sum((p["amount"] for p in pays), ZERO)
    credit = total - applied

    credit_approver = None
    if credit > 0:
        if not customer:
            raise BusinessError("Udhaar needs a named customer. Select or add the customer first.", "credit_needs_customer")
        balance = ledger.customer_balance(customer)
        if balance + credit > customer.credit_limit:
            if cfg.credit_limit_mode == "override":
                credit_approver = resolve_approval(user, "credit_override", approval)

    sale = Sale.objects.create(
        number=next_number("INV", when=when), date=when, customer=customer,
        customer_name=(customer.name_en if customer else (data.get("customer_name") or "Walk-in")).strip()[:120],
        customer_phone=(customer.phone if customer else (data.get("customer_phone") or ""))[:30],
        location=location, shift=shift, cashier=user, price_tier=tier, tendered=tendered, change_given=change,
        paid_total=applied, credit_amount=credit, note=(data.get("note") or "")[:255], client_ref=client_ref,
        credit_override_by=credit_approver if credit_approver and credit_approver != user else None,
        discount_approved_by=discount_approver if discount_approver and discount_approver != user else None,
        quotation=quotation, **totals,
    )
    ref = {"type": "sale", "id": sale.id, "no": sale.number}
    cost_stock = cost_mixed = ZERO
    for l in lines:
        mix = l["mix_job"]
        if mix:
            mix = MixJob.objects.select_for_update().get(pk=mix.pk)
            if mix.status != "ready":
                raise BusinessError(f"Mix {mix.number} is already sold or written off.", "mix_used")
            if mix.location_id != location.id:
                raise BusinessError(f"Mix {mix.number} was made at another location.", "mix_location")
            unit_cost = mix.cost_total
            mix.status = "sold"
            mix.save(update_fields=["status"])
            cost_mixed += money(unit_cost)
        else:
            mv = stock.move(l["sku"], location, -l["qty"], MovementKind.SALE, ref=ref, user=user, when=when)
            unit_cost = (-mv.value / l["qty"]).quantize(Decimal("0.0001"))
            cost_stock += -mv.value
        SaleLine.objects.create(sale=sale, sku=l["sku"], mix_job=mix, name_en=l["name_en"][:200], name_ur=l["name_ur"][:200], qty=l["qty"],
                                unit_price=l["unit_price"], discount=l["discount"], line_total=l["line_total"], unit_cost=unit_cost)
    for p in pays:
        Payment.objects.create(sale=sale, **p)

    jl = [dict(account=ledger.METHOD_ACCOUNT[p["method"]], debit=p["amount"], memo=p["method"]) for p in pays]
    if credit:
        jl.append(dict(account=ledger.AR, debit=credit, customer=customer, memo="Udhaar"))
    if totals["discount_total"]:
        jl.append(dict(account=ledger.DISCOUNTS, debit=totals["discount_total"]))
    jl.append(dict(account=ledger.SALES, credit=totals["subtotal"]))
    if totals["tax_total"]:
        jl.append(dict(account=ledger.TAX, credit=totals["tax_total"]))
    sale.journal = ledger.post(f"Sale {sale.number} · {sale.customer_name}", jl, date=when, source=ref, user=user)
    cost_total = cost_stock + cost_mixed
    if cost_total:
        cl = [dict(account=ledger.COGS, debit=cost_total)]
        if cost_stock:
            cl.append(dict(account=ledger.INVENTORY, credit=cost_stock))
        if cost_mixed:
            cl.append(dict(account=ledger.MIXED, credit=cost_mixed))
        sale.cogs_journal = ledger.post(f"Cost of goods for {sale.number}", cl, date=when, source=ref, user=user)
    sale.cost_total = cost_total
    sale.save(update_fields=["journal", "cogs_journal", "cost_total"])
    audit(user, "sale_created", sale, number=sale.number, total=sale.total, credit=credit)
    return sale


@transaction.atomic
def receive_payment(data, user, *, when=None):
    """Khata payment: Dr cash/bank/wallet, Cr receivable. Never revenue."""
    require(user, "receive_payment")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref:
        existing = CustomerReceipt.objects.filter(client_ref=client_ref).first()
        if existing:
            return existing
    customer = Customer.objects.select_for_update().filter(pk=data.get("customer")).first()
    if not customer:
        raise BusinessError("Customer not found.", "not_found")
    amount = money(D(data.get("amount"), "amount"))
    if amount <= 0:
        raise BusinessError("Enter an amount greater than zero.", "bad_amount")
    method = data.get("method", "cash")
    if method not in METHODS:
        raise BusinessError("Unknown payment method.", "bad_method")
    when = when or local_now()
    loc = stock.default_location()
    r = CustomerReceipt.objects.create(number=next_number("RCP", when=when), date=when, customer=customer, amount=amount, method=method,
                                       reference=(data.get("reference") or "")[:60], note=(data.get("note") or "")[:255],
                                       shift=open_shift_for(user, loc) if loc else None, user=user, client_ref=client_ref)
    r.journal = ledger.post(f"Khata payment {r.number} · {customer.name_en}",
                            [dict(account=ledger.METHOD_ACCOUNT[method], debit=amount), dict(account=ledger.AR, credit=amount, customer=customer)],
                            date=when, source={"type": "receipt", "id": r.id, "no": r.number}, user=user)
    r.save(update_fields=["journal"])
    audit(user, "khata_payment", r, customer=customer.id, amount=amount, method=method)
    return r


@transaction.atomic
def create_return(sale, data, user, *, when=None):
    """Credit note against a posted invoice. data: {lines:[{sale_line, qty, restock}], refund_method, reason, approval}."""
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref:
        existing = SaleReturn.objects.filter(client_ref=client_ref).first()
        if existing:
            return existing
    approver = resolve_approval(user, "refund", data.get("approval"))
    reason = (data.get("reason") or "").strip()
    if not reason:
        raise BusinessError("Enter a reason for the return.", "reason_required")
    refund = data.get("refund_method") or "cash"
    if refund not in METHODS | {"khata"}:
        raise BusinessError("Unknown refund method.", "bad_method")
    if refund == "khata" and not sale.customer:
        raise BusinessError("Khata credit needs a named customer on the original invoice.", "credit_needs_customer")
    sale = Sale.objects.select_for_update().get(pk=sale.pk)
    when = when or local_now()
    items = []
    for raw in data.get("lines") or []:
        sl = SaleLine.objects.select_for_update().filter(pk=raw.get("sale_line"), sale=sale).first()
        if not sl:
            raise BusinessError("Return line does not belong to this invoice.", "bad_line")
        qty = D(raw.get("qty"), "qty")
        if qty <= 0:
            continue
        if qty > sl.qty - sl.returned_qty:
            raise BusinessError(f"Cannot return more than was sold ({(sl.qty - sl.returned_qty).normalize():f} left on this line).", "over_return")
        restock = bool(raw.get("restock", True)) and sl.mix_job_id is None
        items.append((sl, qty, restock))
    if not items:
        raise BusinessError("Choose at least one item to return.", "empty")
    ret = SaleReturn.objects.create(number=next_number("CN", when=when), date=when, sale=sale, refund_method=refund, reason=reason[:255], user=user,
                                    approved_by=approver if approver != user else None, client_ref=client_ref,
                                    shift=open_shift_for(user, sale.location))
    ref = {"type": "return", "id": ret.id, "no": ret.number}
    net = cost_back = ZERO
    for sl, qty, restock in items:
        amount = money(sl.line_total * qty / sl.qty)
        SaleReturnLine.objects.create(ret=ret, sale_line=sl, qty=qty, amount=amount, restock=restock)
        sl.returned_qty += qty
        sl.save(update_fields=["returned_qty"])
        net += amount
        if restock:
            mv = stock.move(sl.sku, sale.location, qty, MovementKind.SALE_RETURN, unit_cost=sl.unit_cost, ref=ref, user=user, when=when, reason=reason)
            cost_back += mv.value
    tax = money(net * sale.tax_rate / 100)
    total = net + tax
    jl = [dict(account=ledger.RETURNS, debit=net)]
    if tax:
        jl.append(dict(account=ledger.TAX, debit=tax))
    if refund == "khata":
        jl.append(dict(account=ledger.AR, credit=total, customer=sale.customer, memo="Credit to khata"))
    else:
        jl.append(dict(account=ledger.METHOD_ACCOUNT[refund], credit=total, memo=f"Refund {refund}"))
    ret.journal = ledger.post(f"Credit note {ret.number} for {sale.number}", jl, date=when, source=ref, user=user)
    if cost_back:
        ledger.post(f"Stock back from {ret.number}", [dict(account=ledger.INVENTORY, debit=cost_back), dict(account=ledger.COGS, credit=cost_back)],
                    date=when, source=ref, user=user)
    ret.total, ret.tax_total, ret.cost_total = total, tax, cost_back
    ret.save(update_fields=["journal", "total", "tax_total", "cost_total"])
    sale.returned_total += total
    sale.save(update_fields=["returned_total"])
    audit(user, "sale_return", ret, sale=sale.number, total=total, approved_by=getattr(approver, "username", ""))
    return ret


# ---- Quotations ----------------------------------------------------------------------------

@transaction.atomic
def save_quotation(data, user, quotation=None, *, when=None):
    require(user, "quotations")
    cfg = ShopSettings.get()
    customer = Customer.objects.filter(pk=data.get("customer")).first() if data.get("customer") else None
    tier = customer.price_tier if customer else (data.get("price_tier") or "retail")
    lines, totals = price_cart(data.get("lines") or [], tier=tier, bill_discount=D(data.get("bill_discount")), tax_rate=cfg.tax_rate, user=user)
    if any(l["mix_job"] for l in lines):
        raise BusinessError("Quotations list base paints; mix jobs are created when the customer buys.", "no_mix_in_quote")
    now = when or local_now()
    valid_days = int(data.get("valid_days") or 15)
    fields = dict(customer=customer, customer_name=(customer.name_en if customer else data.get("customer_name") or "")[:120],
                  customer_phone=(customer.phone if customer else data.get("customer_phone") or "")[:30], site=(data.get("site") or "")[:200],
                  price_tier=tier, note=(data.get("note") or "")[:500], **totals)
    if quotation:
        if quotation.status in ("converted", "cancelled"):
            raise BusinessError("Converted or cancelled quotations cannot be edited.", "locked")
        for k, v in fields.items():
            setattr(quotation, k, v)
        quotation.save()
        quotation.lines.all().delete()
    else:
        quotation = Quotation.objects.create(number=next_number("QT", width=4, when=now), date=now, valid_until=(now + timedelta(days=valid_days)).date(), user=user, **fields)
    for l in lines:
        QuotationLine.objects.create(quotation=quotation, sku=l["sku"], name_en=l["name_en"][:200], name_ur=l["name_ur"][:200], qty=l["qty"],
                                     unit_price=l["unit_price"], discount=l["discount"], line_total=l["line_total"])
    audit(user, "quotation_saved", quotation, total=quotation.total)
    return quotation


@transaction.atomic
def convert_quotation(q, data, user):
    q = Quotation.objects.select_for_update().get(pk=q.pk)
    if q.status == "converted":
        raise BusinessError("Already converted.", "converted")
    if q.status == "cancelled":
        raise BusinessError("Cancelled quotations cannot be converted.", "cancelled")
    payload = dict(data)
    payload["customer"] = q.customer_id
    payload.setdefault("customer_name", q.customer_name)
    payload["lines"] = [dict(sku=l.sku_id, qty=str(l.qty), unit_price=str(l.unit_price), discount=str(l.discount)) for l in q.lines.all()]
    # Prices were agreed on the quotation; re-check stock and credit at conversion time.
    sale = create_sale(payload, user, quotation=q, trust_prices=True)
    q.status = "converted"
    q.save(update_fields=["status"])
    return sale



# ---- Shifts --------------------------------------------------------------------------------

def shift_summary(shift):
    from ..models import SaleReturn as SR
    sales = Sale.objects.filter(shift=shift)
    by_method = {m: ZERO for m in METHODS}
    for row in Payment.objects.filter(sale__shift=shift).values("method").annotate(t=Coalesce(Sum("amount"), ZERO)):
        by_method[row["method"]] = row["t"]
    receipts = {m: ZERO for m in METHODS}
    for row in CustomerReceipt.objects.filter(shift=shift).values("method").annotate(t=Coalesce(Sum("amount"), ZERO)):
        receipts[row["method"]] = row["t"]
    refunds = {m: ZERO for m in METHODS | {"khata"}}
    for row in SR.objects.filter(shift=shift).values("refund_method").annotate(t=Coalesce(Sum("total"), ZERO)):
        refunds[row["refund_method"]] = row["t"]
    agg = sales.aggregate(n=Coalesce(Sum("total"), ZERO), credit=Coalesce(Sum("credit_amount"), ZERO),
                          disc=Coalesce(Sum("discount_total"), ZERO))
    expected_cash = shift.opening_float + by_method["cash"] + receipts["cash"] - refunds["cash"]
    return dict(
        id=shift.id, user=shift.user.display_name, opened_at=shift.opened_at, closed_at=shift.closed_at, opening_float=shift.opening_float,
        invoices=sales.count(), sales_total=agg["n"], credit_sales=agg["credit"], discounts=agg["disc"],
        sales_by_method=by_method, khata_receipts=receipts, refunds=refunds,
        expected_cash=expected_cash, counted_cash=shift.counted_cash,
        difference=(shift.counted_cash - expected_cash) if shift.counted_cash is not None else None,
        expected_other={m: by_method[m] + receipts[m] - refunds[m] for m in METHODS if m != "cash"},
    )


@transaction.atomic
def open_shift(user, location, opening_float):
    if open_shift_for(user, location):
        raise BusinessError("You already have an open shift here.", "shift_open")
    s = Shift.objects.create(user=user, location=location, opened_at=local_now(), opening_float=money(D(opening_float, "float")))
    audit(user, "shift_opened", s, float=s.opening_float)
    return s


@transaction.atomic
def close_shift(shift, user, counted_cash, note="", *, when=None):
    shift = Shift.objects.select_for_update().get(pk=shift.pk)
    if shift.closed_at:
        raise BusinessError("Shift already closed.", "shift_closed")
    if shift.user_id != user.id and not can(user, "reports"):
        raise BusinessError("Only the cashier or a manager can close this shift.", "forbidden", status=403)
    if counted_cash in (None, ""):
        raise BusinessError("Enter the cash you counted.", "counted_required")
    shift.counted_cash = money(D(counted_cash, "counted cash"))
    if shift.counted_cash < 0:
        raise BusinessError("Counted cash cannot be negative.", "bad_amount")
    shift.expected_cash = shift_summary(shift)["expected_cash"]
    shift.closed_at = when or local_now()
    shift.note = note[:255]
    shift.save()
    diff = shift.counted_cash - shift.expected_cash
    if diff:
        # Cash over/short is booked so the cash account matches the drawer.
        lines = ([dict(account=ledger.CASH, debit=diff), dict(account=ledger.CASH_OVER_SHORT, credit=diff)] if diff > 0
                 else [dict(account=ledger.CASH_OVER_SHORT, debit=-diff), dict(account=ledger.CASH, credit=-diff)])
        ledger.post(f"Cash {'over' if diff > 0 else 'short'} · shift {shift.id} · {shift.user.display_name}", lines, date=shift.closed_at, user=user,
                    source={"type": "shift", "id": shift.id, "no": f"SHIFT-{shift.id}"})
    audit(user, "shift_closed", shift, expected=shift.expected_cash, counted=shift.counted_cash)
    return shift
