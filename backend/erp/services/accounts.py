"""Expenses, owner drawings, money transfers, manual journals, opening balances."""
from django.db import transaction

from ..models import Account, Customer, Expense, MovementKind, Supplier
from . import ledger, stock
from .common import BusinessError, D, audit, local_now, money, next_number, require


def _method_account(method):
    code = ledger.METHOD_ACCOUNT.get(method)
    if not code:
        raise BusinessError("Unknown payment method.", "bad_method")
    return code


@transaction.atomic
def record_expense(data, user, *, when=None):
    require(user, "expenses")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref and Expense.objects.filter(client_ref=client_ref).exists():
        return Expense.objects.get(client_ref=client_ref)
    cat = Account.objects.filter(pk=data.get("category"), type="expense", is_expense_category=True).first()
    if not cat:
        raise BusinessError("Choose an expense category.", "bad_category")
    amount = money(D(data.get("amount"), "amount"))
    if amount <= 0:
        raise BusinessError("Enter an amount greater than zero.", "bad_amount")
    method = data.get("method") or "cash"
    when = when or local_now()
    e = Expense.objects.create(number=next_number("EXP", width=4, when=when), date=when, category=cat, amount=amount, method=method,
                               memo=(data.get("memo") or "")[:255], user=user, client_ref=client_ref)
    e.journal = ledger.post(f"{cat.name_en}: {e.memo or e.number}", [dict(account=cat, debit=amount), dict(account=_method_account(method), credit=amount)],
                            date=when, source={"type": "expense", "id": e.id, "no": e.number}, user=user)
    e.save(update_fields=["journal"])
    audit(user, "expense", e, amount=amount, category=cat.code)
    return e


@transaction.atomic
def owner_drawing(data, user, *, when=None):
    require(user, "journals")
    amount = money(D(data.get("amount"), "amount"))
    if amount <= 0:
        raise BusinessError("Enter an amount greater than zero.", "bad_amount")
    je = ledger.post(f"Owner drawing · {(data.get('memo') or '').strip()}".strip(" ·"),
                     [dict(account=ledger.DRAWINGS, debit=amount), dict(account=_method_account(data.get("method") or "cash"), credit=amount)],
                     date=when, user=user, source={"type": "drawing"})
    audit(user, "owner_drawing", je, amount=amount)
    return je


@transaction.atomic
def transfer_money(data, user, *, when=None):
    """e.g. bank deposit: cash -> bank; wallet settlement: jazzcash -> bank."""
    require(user, "journals")
    src, dst = data.get("from") or "cash", data.get("to") or "bank"
    if src == dst:
        raise BusinessError("Choose two different accounts.", "same_account")
    amount = money(D(data.get("amount"), "amount"))
    if amount <= 0:
        raise BusinessError("Enter an amount greater than zero.", "bad_amount")
    je = ledger.post(f"Transfer {src} → {dst} · {(data.get('memo') or '').strip()}".strip(" ·"),
                     [dict(account=_method_account(dst), debit=amount), dict(account=_method_account(src), credit=amount)],
                     date=when, user=user, source={"type": "transfer"})
    audit(user, "money_transfer", je, amount=amount, src=src, dst=dst)
    return je


@transaction.atomic
def manual_journal(data, user):
    require(user, "journals")
    lines = []
    for raw in data.get("lines") or []:
        a = Account.objects.filter(code=raw.get("account")).first()
        if not a:
            raise BusinessError(f"Unknown account {raw.get('account')}.", "bad_account")
        if a.code in (ledger.AR, ledger.AP, ledger.INVENTORY, ledger.GRNI, ledger.MIXED):
            raise BusinessError(f"{a.name_en} is controlled by its own screens (khata, suppliers, stock). Use those instead.", "control_account")
        lines.append(dict(account=a, debit=D(raw.get("debit")), credit=D(raw.get("credit")), memo=raw.get("memo") or ""))
    memo = (data.get("memo") or "").strip()
    if not memo:
        raise BusinessError("Add a description.", "memo_required")
    je = ledger.post(memo, lines, user=user, source={"type": "manual"})
    audit(user, "manual_journal", je)
    return je


@transaction.atomic
def opening_customer_balance(customer, amount, user, when=None):
    if amount:
        ledger.post(f"Opening balance · {customer.name_en}", [dict(account=ledger.AR, debit=amount, customer=customer), dict(account=ledger.OPENING, credit=amount)],
                    date=when, user=user, source={"type": "opening", "id": customer.id})


@transaction.atomic
def opening_supplier_balance(supplier, amount, user, when=None):
    if amount:
        ledger.post(f"Opening balance · {supplier.name}", [dict(account=ledger.OPENING, debit=amount), dict(account=ledger.AP, credit=amount, supplier=supplier)],
                    date=when, user=user, source={"type": "opening", "id": supplier.id})


@transaction.atomic
def opening_stock(items, location, user, when=None):
    """items: [(sku, qty, unit_cost)]"""
    total = 0
    for sku, qty, cost in items:
        if qty:
            total += stock.move(sku, location, qty, MovementKind.OPENING, unit_cost=cost, user=user, when=when, ref={"type": "opening", "no": "OPENING"}).value
    if total:
        ledger.post("Opening stock", [dict(account=ledger.INVENTORY, debit=total), dict(account=ledger.OPENING, credit=total)], date=when, user=user,
                    source={"type": "opening", "no": "OPENING"})
    return total


__all__ = ["record_expense", "owner_drawing", "transfer_money", "manual_journal", "opening_customer_balance", "opening_supplier_balance",
           "opening_stock", "Customer", "Supplier"]
