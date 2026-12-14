"""All stock changes go through move(). It locks the stock row, blocks negative stock unless allowed,
keeps the moving weighted-average cost, and writes an immutable movement record."""
from decimal import Decimal

from ..models import SKU, Location, MovementKind, ShopSettings, StockCount, StockCountLine, StockLevel, StockMovement, StockTransfer, StockTransferLine
from . import ledger
from .common import ZERO, BusinessError, audit, local_now, money, next_number



def level_for_update(sku, location):
    lvl, _ = StockLevel.objects.select_for_update().get_or_create(sku=sku, location=location, defaults={"qty": ZERO})
    return lvl


def total_qty_for_update(sku):
    return sum((l.qty for l in StockLevel.objects.select_for_update().filter(sku=sku)), ZERO)


def move(sku, location, qty, kind, *, unit_cost=None, ref=None, reason="", user=None, when=None, lot_no="", expiry=None, allow_negative=None):
    """Signed qty change. Returns the StockMovement; movement.value is the exact signed change in inventory value
    and is what callers must post to the ledger, so stock valuation and the Inventory account always match.
    Inbound costed movements (receipts, returns, opening, count gains) add qty x unit_cost and update the moving average.
    Outbound movements remove value at the current average; the last unit out takes whatever value is left.
    Transfers move quantity between locations without changing value. Caller must be inside transaction.atomic()."""
    qty = Decimal(qty)
    if qty == 0:
        raise BusinessError("Quantity cannot be zero.", "zero_qty")
    sku = SKU.objects.select_for_update().get(pk=sku.pk)  # serialises all stock changes for this SKU
    lvl = level_for_update(sku, location)
    if allow_negative is None:
        allow_negative = ShopSettings.get().allow_negative_stock
    new_qty = lvl.qty + qty
    if new_qty < 0 and not allow_negative:
        raise BusinessError(
            f"Not enough stock for {sku.sku} at {location.name_en}: {lvl.qty.normalize():f} available, {(-qty).normalize():f} needed.",
            "insufficient_stock", extra={"sku": sku.id, "available": str(lvl.qty)},
        )
    total_before = sum((l.qty for l in StockLevel.objects.filter(sku=sku)), ZERO)
    if kind in (MovementKind.TRANSFER_IN, MovementKind.TRANSFER_OUT):
        value = ZERO
        cost = sku.avg_cost
    elif qty > 0:
        cost = Decimal(unit_cost) if unit_cost is not None else sku.avg_cost
        value = money(qty * cost)
    else:
        cost = sku.avg_cost
        if total_before > 0 and total_before + qty <= 0:
            value = -sku.stock_value  # last units out take all remaining value
        elif total_before > 0:
            value = -money(-qty * sku.stock_value / total_before)
        else:
            value = -money(-qty * sku.avg_cost)
    total_after = total_before + qty
    sku.stock_value += value
    if total_after > 0 and value:
        sku.avg_cost = (sku.stock_value / total_after).quantize(Decimal("0.0001"))
    sku.save(update_fields=["avg_cost", "stock_value"])
    lvl.qty = new_qty
    lvl.save(update_fields=["qty"])
    return StockMovement.objects.create(
        created_at=when or local_now(), sku=sku, location=location, kind=kind, qty=qty, unit_cost=cost, value=value, balance_after=new_qty,
        ref_type=(ref or {}).get("type", ""), ref_id=(ref or {}).get("id"), ref_no=(ref or {}).get("no", ""),
        reason=reason[:255], lot_no=lot_no, expiry=expiry, user=user,
    )


def adjust(sku, location, qty, kind, reason, user, when=None):
    """Damage / leakage / manual adjustment with its journal at average cost."""
    if kind not in (MovementKind.DAMAGE, MovementKind.ADJUSTMENT):
        raise BusinessError("Unsupported adjustment type.", "bad_kind")
    if not reason.strip():
        raise BusinessError("A reason is required for stock adjustments.", "reason_required")
    if kind == MovementKind.DAMAGE and qty > 0:
        raise BusinessError("Damage must reduce stock.", "bad_qty")
    mv = move(sku, location, qty, kind, reason=reason, user=user, when=when, ref={"type": "adjustment", "no": ""})
    value = abs(mv.value)
    if value:
        lines = ([dict(account=ledger.STOCK_LOSS, debit=value), dict(account=ledger.INVENTORY, credit=value)] if qty < 0
                 else [dict(account=ledger.INVENTORY, debit=value), dict(account=ledger.STOCK_LOSS, credit=value)])
        je = ledger.post(f"Stock {kind}: {sku.sku} {qty.normalize():f} · {reason}", lines, date=when, user=user,
                         source={"type": "stock", "id": mv.id, "no": sku.sku})
        mv.ref_no = je.number
        mv.save(update_fields=["ref_no"])
    audit(user, f"stock_{kind}", sku, qty=qty, reason=reason, location=location.code)
    return mv


def transfer(from_loc, to_loc, items, user, note=""):
    if from_loc == to_loc:
        raise BusinessError("Choose two different locations.", "same_location")
    if not items:
        raise BusinessError("Add at least one item.", "empty")
    t = StockTransfer.objects.create(number=next_number("TRF"), date=local_now(), from_location=from_loc, to_location=to_loc, note=note, user=user)
    for sku, qty in items:
        if qty <= 0:
            raise BusinessError("Transfer quantities must be positive.", "bad_qty")
        StockTransferLine.objects.create(transfer=t, sku=sku, qty=qty)
        ref = {"type": "transfer", "id": t.id, "no": t.number}
        move(sku, from_loc, -qty, MovementKind.TRANSFER_OUT, ref=ref, user=user, allow_negative=False)
        move(sku, to_loc, qty, MovementKind.TRANSFER_IN, ref=ref, user=user)
    audit(user, "stock_transfer", t, lines=len(items))
    return t


def create_count(location, items, user, note=""):
    c = StockCount.objects.create(number=next_number("CNT"), location=location, user=user, note=note)
    for sku, counted in items:
        lvl = StockLevel.objects.filter(sku=sku, location=location).first()
        StockCountLine.objects.create(count=c, sku=sku, system_qty=lvl.qty if lvl else ZERO, counted_qty=counted)
    return c


def post_count(count, user):
    if count.status != "draft":
        raise BusinessError("This count is already posted.", "already_posted")
    gain = loss = ZERO
    for line in count.lines.select_related("sku"):
        current = level_for_update(line.sku, count.location).qty
        diff = line.counted_qty - current
        if diff == 0:
            continue
        mv = move(line.sku, count.location, diff, MovementKind.COUNT, reason=f"Stock count {count.number}", user=user,
                  ref={"type": "count", "id": count.id, "no": count.number}, allow_negative=True)
        if mv.value > 0:
            gain += mv.value
        else:
            loss -= mv.value
    net = gain - loss
    if net:
        lines = ([dict(account=ledger.INVENTORY, debit=net), dict(account=ledger.STOCK_LOSS, credit=net)] if net > 0
                 else [dict(account=ledger.STOCK_LOSS, debit=-net), dict(account=ledger.INVENTORY, credit=-net)])
        ledger.post(f"Stock count {count.number}", lines, user=user, source={"type": "count", "id": count.id, "no": count.number})
    count.status = "posted"
    count.posted_at = local_now()
    count.save(update_fields=["status", "posted_at"])
    audit(user, "stock_count_posted", count, gain=gain, loss=loss)
    return count


def on_hand(sku, location=None):
    qs = StockLevel.objects.filter(sku=sku)
    if location:
        qs = qs.filter(location=location)
    return sum((l.qty for l in qs), ZERO)


def default_location():
    return Location.objects.filter(kind="shop", is_active=True).order_by("id").first()
