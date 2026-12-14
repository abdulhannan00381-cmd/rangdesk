"""Purchasing: PO -> goods receipt (stock +, Dr Inventory / Cr GRNI) -> supplier bill (Dr GRNI / Cr Payables) -> payment.
Stock rises only on receipt; a bill never changes stock."""
from django.db import transaction

from ..models import (
    SKU, Account, GoodsReceipt, GoodsReceiptLine, Location, MovementKind, PurchaseOrder, PurchaseOrderLine, PurchaseReturn,
    PurchaseReturnLine, Supplier, SupplierBill, SupplierPayment,
)
from . import ledger, stock
from .common import ZERO, BusinessError, D, audit, local_now, money, next_number, require


def _supplier(pk):
    s = Supplier.objects.filter(pk=pk).first()
    if not s:
        raise BusinessError("Supplier not found.", "not_found")
    return s


def _location(pk):
    loc = Location.objects.filter(pk=pk).first() if pk else stock.default_location()
    if not loc:
        raise BusinessError("Location not found.", "not_found")
    return loc


@transaction.atomic
def save_po(data, user, po=None, *, when=None):
    require(user, "purchase_order")
    supplier = _supplier(data.get("supplier"))
    if po and po.status not in ("draft", "ordered"):
        raise BusinessError("Only draft or ordered POs can be edited.", "locked")
    if po and po.receipts.exists():
        raise BusinessError("This PO already has receipts; create a new PO for changes.", "locked")
    lines = []
    for raw in data.get("lines") or []:
        sku = SKU.objects.filter(pk=raw.get("sku")).first()
        qty, cost = D(raw.get("qty"), "qty"), D(raw.get("unit_cost"), "cost")
        if not sku or qty <= 0 or cost < 0:
            raise BusinessError("Each line needs a product, a positive quantity and a cost.", "bad_line")
        lines.append((sku, qty, cost))
    if not lines:
        raise BusinessError("Add at least one line.", "empty")
    fields = dict(supplier=supplier, location=_location(data.get("location")), expected_date=data.get("expected_date") or None,
                  note=(data.get("note") or "")[:255], total=sum((money(q * c) for _, q, c in lines), ZERO),
                  status="ordered" if data.get("status", "ordered") == "ordered" else "draft")
    if po:
        for k, v in fields.items():
            setattr(po, k, v)
        po.save()
        po.lines.all().delete()
    else:
        when = when or local_now()
        po = PurchaseOrder.objects.create(number=next_number("PO", width=4, when=when), date=when, user=user, **fields)
    for sku, qty, cost in lines:
        PurchaseOrderLine.objects.create(po=po, sku=sku, qty_ordered=qty, unit_cost=cost)
    audit(user, "po_saved", po, total=po.total)
    return po


@transaction.atomic
def receive_goods(data, user, *, when=None):
    """data: {supplier, po?, location, supplier_ref, lines:[{sku, po_line?, qty, unit_cost, lot_no, expiry}]}"""
    require(user, "stock_receive")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref and GoodsReceipt.objects.filter(client_ref=client_ref).exists():
        return GoodsReceipt.objects.get(client_ref=client_ref)
    po = PurchaseOrder.objects.select_for_update().filter(pk=data.get("po")).first() if data.get("po") else None
    if po and po.status in ("received", "cancelled", "draft"):
        raise BusinessError("This PO is not open for receiving.", "po_closed")
    supplier = po.supplier if po else _supplier(data.get("supplier"))
    location = _location(data.get("location") or (po.location_id if po else None))
    when = when or local_now()
    grn = GoodsReceipt.objects.create(number=next_number("GRN", width=5, when=when), supplier=supplier, po=po, location=location, date=when,
                                      supplier_ref=(data.get("supplier_ref") or "")[:60], user=user, client_ref=client_ref)
    ref = {"type": "grn", "id": grn.id, "no": grn.number}
    total = ZERO
    for raw in data.get("lines") or []:
        qty = D(raw.get("qty"), "qty")
        if qty == 0:
            continue
        if qty < 0:
            raise BusinessError("Received quantity cannot be negative.", "bad_qty")
        pol = None
        if raw.get("po_line"):
            pol = PurchaseOrderLine.objects.select_for_update().filter(pk=raw["po_line"], po=po).first()
            if not pol:
                raise BusinessError("PO line does not belong to this PO.", "bad_line")
            sku, cost = pol.sku, D(raw.get("unit_cost") or pol.unit_cost)
            if pol.qty_received + qty > pol.qty_ordered:
                raise BusinessError(f"{sku.sku}: receiving more than ordered ({(pol.qty_ordered - pol.qty_received).normalize():f} pending).", "over_receive")
            pol.qty_received += qty
            pol.save(update_fields=["qty_received"])
        else:
            sku = SKU.objects.filter(pk=raw.get("sku")).first()
            if not sku:
                raise BusinessError("Product not found.", "not_found")
            cost = D(raw.get("unit_cost"), "cost")
        if cost < 0:
            raise BusinessError("Cost cannot be negative.", "bad_cost")
        GoodsReceiptLine.objects.create(grn=grn, po_line=pol, sku=sku, qty=qty, unit_cost=cost, lot_no=(raw.get("lot_no") or "")[:40], expiry=raw.get("expiry") or None)
        mv = stock.move(sku, location, qty, MovementKind.RECEIPT, unit_cost=cost, ref=ref, user=user, when=when, lot_no=raw.get("lot_no") or "",
                        expiry=raw.get("expiry") or None)
        if cost != sku.cost_price:
            SKU.objects.filter(pk=sku.pk).update(cost_price=cost)
        total += mv.value
    if not grn.lines.exists():
        raise BusinessError("Enter at least one received quantity.", "empty")
    grn.total = total
    grn.journal = ledger.post(f"Goods received {grn.number} from {supplier.name}",
                              [dict(account=ledger.INVENTORY, debit=total), dict(account=ledger.GRNI, credit=total, supplier=supplier)],
                              date=when, source=ref, user=user) if total else None
    grn.save(update_fields=["total", "journal"])
    if po:
        lines = list(po.lines.all())
        po.status = "received" if all(l.qty_received >= l.qty_ordered for l in lines) else "partial"
        po.save(update_fields=["status"])
    audit(user, "goods_received", grn, total=total)
    return grn


@transaction.atomic
def create_bill(data, user, *, when=None):
    require(user, "supplier_bills")
    supplier = _supplier(data.get("supplier"))
    grns = list(GoodsReceipt.objects.select_for_update().filter(pk__in=data.get("grns") or [], supplier=supplier))
    if len(grns) != len(set(data.get("grns") or [])):
        raise BusinessError("Some goods receipts are missing or belong to another supplier.", "bad_grn")
    if any(g.billed for g in grns):
        raise BusinessError("A selected goods receipt is already billed.", "already_billed")
    goods = sum((g.total for g in grns), ZERO)
    charges = money(D(data.get("other_charges"), "charges"))
    if charges < 0:
        raise BusinessError("Charges cannot be negative.", "bad_amount")
    charges_acc = None
    if charges:
        charges_acc = Account.objects.filter(code=data.get("charges_account") or "6030", type="expense").first()
        if not charges_acc:
            raise BusinessError("Choose an expense account for the extra charges.", "bad_account")
    total = goods + charges
    if total <= 0:
        raise BusinessError("Link at least one goods receipt or enter charges.", "empty")
    when = when or local_now()
    bill = SupplierBill.objects.create(number=next_number("BILL", width=4, when=when), supplier=supplier, supplier_invoice_no=(data.get("supplier_invoice_no") or "")[:60],
                                       date=when, due_date=data.get("due_date") or None, goods_amount=goods, other_charges=charges,
                                       charges_account=charges_acc, total=total, user=user)
    bill.grns.set(grns)
    for g in grns:
        g.billed = True
        g.save(update_fields=["billed"])
    jl = []
    if goods:
        jl.append(dict(account=ledger.GRNI, debit=goods, supplier=supplier))
    if charges:
        jl.append(dict(account=charges_acc, debit=charges))
    jl.append(dict(account=ledger.AP, credit=total, supplier=supplier))
    bill.journal = ledger.post(f"Supplier bill {bill.number} · {supplier.name}", jl, date=when, source={"type": "bill", "id": bill.id, "no": bill.number}, user=user)
    bill.save(update_fields=["journal"])
    audit(user, "supplier_bill", bill, total=total)
    return bill


@transaction.atomic
def pay_supplier(data, user, *, when=None):
    require(user, "supplier_pay")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref and SupplierPayment.objects.filter(client_ref=client_ref).exists():
        return SupplierPayment.objects.get(client_ref=client_ref)
    supplier = _supplier(data.get("supplier"))
    amount = money(D(data.get("amount"), "amount"))
    if amount <= 0:
        raise BusinessError("Enter an amount greater than zero.", "bad_amount")
    method = data.get("method") or "bank"
    if method not in ledger.METHOD_ACCOUNT:
        raise BusinessError("Unknown payment method.", "bad_method")
    bill = None
    if data.get("bill"):
        bill = SupplierBill.objects.select_for_update().filter(pk=data["bill"], supplier=supplier).first()
        if not bill:
            raise BusinessError("Bill not found for this supplier.", "not_found")
        if amount > bill.total - bill.paid:
            raise BusinessError("Payment is more than the bill's open amount.", "overpay")
    when = when or local_now()
    p = SupplierPayment.objects.create(number=next_number("PAY", width=5, when=when), supplier=supplier, bill=bill, date=when, amount=amount, method=method,
                                       reference=(data.get("reference") or "")[:60], user=user, client_ref=client_ref)
    p.journal = ledger.post(f"Payment {p.number} to {supplier.name}",
                            [dict(account=ledger.AP, debit=amount, supplier=supplier), dict(account=ledger.METHOD_ACCOUNT[method], credit=amount)],
                            date=when, source={"type": "supplier_payment", "id": p.id, "no": p.number}, user=user)
    p.save(update_fields=["journal"])
    if bill:
        bill.paid += amount
        bill.save(update_fields=["paid"])
    audit(user, "supplier_payment", p, amount=amount)
    return p


@transaction.atomic
def purchase_return(data, user, *, when=None):
    """Goods back to supplier: stock out at average cost, supplier credited at the agreed return cost; difference to price variance."""
    require(user, "stock_receive")
    supplier = _supplier(data.get("supplier"))
    location = _location(data.get("location"))
    reason = (data.get("reason") or "").strip()
    if not reason:
        raise BusinessError("Enter a reason for the return.", "reason_required")
    when = when or local_now()
    r = PurchaseReturn.objects.create(number=next_number("PR", width=4, when=when), supplier=supplier, location=location, date=when, reason=reason[:255], user=user)
    ref = {"type": "purchase_return", "id": r.id, "no": r.number}
    credit_value = stock_value = ZERO
    for raw in data.get("lines") or []:
        sku = SKU.objects.filter(pk=raw.get("sku")).first()
        qty = D(raw.get("qty"), "qty")
        if not sku or qty <= 0:
            raise BusinessError("Each line needs a product and a positive quantity.", "bad_line")
        cost = D(raw.get("unit_cost")) if raw.get("unit_cost") not in (None, "") else sku.cost_price
        PurchaseReturnLine.objects.create(ret=r, sku=sku, qty=qty, unit_cost=cost)
        mv = stock.move(sku, location, -qty, MovementKind.PURCHASE_RETURN, ref=ref, user=user, when=when, reason=reason, allow_negative=False)
        credit_value += money(qty * cost)
        stock_value += -mv.value
    if not credit_value and not stock_value:
        raise BusinessError("Add at least one line.", "empty")
    r.total = credit_value
    jl = [dict(account=ledger.AP, debit=credit_value, supplier=supplier), dict(account=ledger.INVENTORY, credit=stock_value)]
    diff = stock_value - credit_value
    if diff:
        jl.append(dict(account=ledger.PRICE_VAR, debit=diff))
    r.journal = ledger.post(f"Return to supplier {r.number} · {supplier.name}", jl, date=when, source=ref, user=user)
    r.save(update_fields=["total", "journal"])
    audit(user, "purchase_return", r, total=credit_value)
    return r


def reorder_suggestions():
    from django.db.models import Sum
    from django.db.models.functions import Coalesce
    out = []
    pending = {row["sku"]: row["p"] for row in PurchaseOrderLine.objects.filter(po__status__in=("ordered", "partial"))
               .values("sku").annotate(p=Coalesce(Sum("qty_ordered"), ZERO) - Coalesce(Sum("qty_received"), ZERO))}
    for sku in SKU.objects.filter(is_active=True, reorder_level__gt=0).select_related("product"):
        qty = stock.on_hand(sku)
        if qty <= sku.reorder_level:
            incoming = pending.get(sku.id, ZERO)
            suggest = max(sku.reorder_level * 2 - qty - incoming, ZERO)
            out.append(dict(sku=sku.id, code=sku.sku, name_en=f"{sku.product.name_en} {sku.shade_name_en} {sku.pack_label_en}".strip(),
                            name_ur=f"{sku.product.name_ur} {sku.shade_name_ur} {sku.pack_label_ur}".strip(), on_hand=qty, reorder_level=sku.reorder_level,
                            incoming=incoming, suggested_qty=suggest.quantize(ZERO) if suggest == suggest.to_integral() else suggest, unit_cost=sku.cost_price))
    return out
