"""Double-entry posting. Every business event calls post(); nothing writes JournalLine directly."""
from collections import defaultdict
from decimal import Decimal

from django.db.models import Q, Sum
from django.db.models.functions import Coalesce

from ..models import Account, JournalEntry, JournalLine
from .common import ZERO, BusinessError, local_now, money, next_number

# Chart of accounts codes used by the system.
CASH, BANK, CARD, JAZZCASH, EASYPAISA = "1000", "1010", "1015", "1020", "1025"
AR, INVENTORY, MIXED = "1100", "1200", "1210"
FIXED = "1500"
AP, GRNI, TAX = "2000", "2010", "2100"
CAPITAL, RETAINED, DRAWINGS, OPENING = "3000", "3010", "3100", "3900"
SALES, RETURNS, DISCOUNTS = "4000", "4010", "4020"
COGS, STOCK_LOSS, PRICE_VAR = "5000", "5010", "5020"
CASH_OVER_SHORT = "6060"

METHOD_ACCOUNT = {"cash": CASH, "bank": BANK, "card": CARD, "jazzcash": JAZZCASH, "easypaisa": EASYPAISA}

CHART = [
    (CASH, "Cash in hand", "نقد", "asset"), (BANK, "Bank account", "بینک اکاؤنٹ", "asset"),
    (CARD, "Card settlements", "کارڈ سیٹلمنٹ", "asset"), (JAZZCASH, "JazzCash wallet", "جاز کیش", "asset"),
    (EASYPAISA, "Easypaisa wallet", "ایزی پیسہ", "asset"), (AR, "Accounts receivable (khata)", "وصولی طلب (کھاتہ)", "asset"),
    (INVENTORY, "Inventory", "اسٹاک", "asset"), (MIXED, "Mixed paint awaiting sale", "مکس شدہ پینٹ (غیر فروخت)", "asset"),
    (FIXED, "Shop fittings & equipment", "دکان کا سامان", "asset"),
    (AP, "Accounts payable (suppliers)", "واجب الادا (سپلائر)", "liability"), (GRNI, "Goods received, not billed", "وصول شدہ مال، بل باقی", "liability"),
    (TAX, "Tax payable", "واجب الادا ٹیکس", "liability"),
    (CAPITAL, "Owner's capital", "مالک کا سرمایہ", "equity"), (RETAINED, "Retained earnings", "جمع شدہ منافع", "equity"),
    (DRAWINGS, "Owner drawings", "مالک کی نکاسی", "equity"), (OPENING, "Opening balance equity", "ابتدائی بیلنس", "equity"),
    (SALES, "Sales", "فروخت", "income"), (RETURNS, "Sales returns", "فروخت واپسی", "income"), (DISCOUNTS, "Sales discounts", "فروخت رعایت", "income"),
    (COGS, "Cost of goods sold", "فروخت شدہ مال کی لاگت", "expense"), (STOCK_LOSS, "Stock loss & adjustments", "اسٹاک نقصان و ایڈجسٹمنٹ", "expense"),
    (PRICE_VAR, "Purchase price variance", "خریداری قیمت فرق", "expense"),
    ("6000", "Rent", "کرایہ", "expense"), ("6010", "Salaries & wages", "تنخواہیں", "expense"), ("6020", "Electricity & utilities", "بجلی و یوٹیلٹی", "expense"),
    ("6030", "Transport & loading", "ٹرانسپورٹ و لوڈنگ", "expense"), ("6040", "Shop maintenance", "دکان کی مرمت", "expense"),
    ("6050", "Bank & wallet charges", "بینک و والٹ چارجز", "expense"), ("6060", "Cash over / short", "نقد کمی / زیادتی", "expense"), ("6090", "Miscellaneous", "متفرق", "expense"),
]


def ensure_chart():
    for code, en, ur, typ in CHART:
        Account.objects.get_or_create(code=code, defaults=dict(name_en=en, name_ur=ur, type=typ, is_expense_category=code.startswith("6") and code != CASH_OVER_SHORT))


_acc_cache = {}


def acc(code):
    a = _acc_cache.get(code)
    if a is None or not Account.objects.filter(pk=a.pk).exists():
        try:
            a = Account.objects.get(code=code)
        except Account.DoesNotExist:
            ensure_chart()
            a = Account.objects.get(code=code)
        _acc_cache[code] = a
    return a


def post(memo, lines, *, date=None, source=None, user=None, reversal_of=None):
    """lines: list of dicts {account: code|Account, debit|credit: Decimal, customer?, supplier?, memo?}.
    Zero lines are dropped. Raises if unbalanced or empty."""
    clean = []
    for ln in lines:
        dr, cr = money(ln.get("debit", ZERO) or ZERO), money(ln.get("credit", ZERO) or ZERO)
        if dr < 0:
            dr, cr = ZERO, cr - dr
        if cr < 0:
            cr, dr = ZERO, dr - cr
        net = dr - cr
        if net == 0:
            continue
        account = ln["account"] if isinstance(ln["account"], Account) else acc(ln["account"])
        clean.append(JournalLine(account=account, debit=net if net > 0 else ZERO, credit=-net if net < 0 else ZERO,
                                 customer=ln.get("customer"), supplier=ln.get("supplier"), memo=ln.get("memo", "")[:255]))
    if not clean:
        raise BusinessError("Nothing to post.", "empty_journal")
    tdr = sum(l.debit for l in clean)
    tcr = sum(l.credit for l in clean)
    if tdr != tcr:
        raise BusinessError(f"Journal does not balance (Dr {tdr} / Cr {tcr}).", "unbalanced")
    when = date or local_now()
    entry = JournalEntry.objects.create(
        number=next_number("JE", when=when), date=when, memo=memo[:255], created_by=user, reversal_of=reversal_of,
        source_type=(source or {}).get("type", ""), source_id=(source or {}).get("id"), source_no=(source or {}).get("no", ""),
    )
    for l in clean:
        l.entry = entry
    JournalLine.objects.bulk_create(clean)
    return entry


def reverse(entry, user, memo=None):
    if JournalEntry.objects.filter(reversal_of=entry).exists():
        raise BusinessError("This entry is already reversed.", "already_reversed")
    if entry.reversal_of_id:
        raise BusinessError("A reversal cannot itself be reversed; post a new entry instead.", "is_reversal")
    lines = [dict(account=l.account, debit=l.credit, credit=l.debit, customer=l.customer, supplier=l.supplier, memo=l.memo) for l in entry.lines.all()]
    return post(memo or f"Reversal of {entry.number}", lines, user=user, reversal_of=entry,
                source={"type": "reversal", "id": entry.id, "no": entry.number})


# ---- Balances ------------------------------------------------------------------------------

def _sum(qs):
    r = qs.aggregate(dr=Coalesce(Sum("debit"), ZERO), cr=Coalesce(Sum("credit"), ZERO))
    return r["dr"], r["cr"]


def customer_balance(customer, as_of=None):
    qs = JournalLine.objects.filter(customer=customer, account__code=AR)
    if as_of:
        qs = qs.filter(entry__date__lte=as_of)
    dr, cr = _sum(qs)
    return dr - cr


def supplier_balance(supplier, as_of=None):
    qs = JournalLine.objects.filter(supplier=supplier, account__code=AP)
    if as_of:
        qs = qs.filter(entry__date__lte=as_of)
    dr, cr = _sum(qs)
    return cr - dr


def account_balances(date_from=None, date_to=None):
    """{code: (debit_total, credit_total)} over a date range (inclusive datetimes)."""
    qs = JournalLine.objects.all()
    if date_from:
        qs = qs.filter(entry__date__gte=date_from)
    if date_to:
        qs = qs.filter(entry__date__lte=date_to)
    out = defaultdict(lambda: (ZERO, ZERO))
    for row in qs.values("account__code").annotate(dr=Coalesce(Sum("debit"), ZERO), cr=Coalesce(Sum("credit"), ZERO)):
        out[row["account__code"]] = (row["dr"], row["cr"])
    return out


def trial_balance(as_of=None):
    bals = account_balances(date_to=as_of)
    rows, tdr, tcr = [], ZERO, ZERO
    for a in Account.objects.all():
        dr, cr = bals.get(a.code, (ZERO, ZERO))
        net = dr - cr
        if net == 0:
            continue
        row = dict(code=a.code, name_en=a.name_en, name_ur=a.name_ur, type=a.type,
                   debit=net if net > 0 else ZERO, credit=-net if net < 0 else ZERO)
        tdr += row["debit"]
        tcr += row["credit"]
        rows.append(row)
    return dict(rows=rows, total_debit=tdr, total_credit=tcr, balanced=tdr == tcr)


def profit_and_loss(date_from, date_to):
    bals = account_balances(date_from, date_to)
    accounts = {a.code: a for a in Account.objects.all()}

    def inc(code):
        dr, cr = bals.get(code, (ZERO, ZERO))
        return cr - dr

    def exp(code):
        dr, cr = bals.get(code, (ZERO, ZERO))
        return dr - cr

    gross_sales = inc(SALES)
    returns = -inc(RETURNS)
    discounts = -inc(DISCOUNTS)
    net_revenue = gross_sales - returns - discounts
    cost_lines = [(c, exp(c)) for c in sorted(accounts) if c.startswith("5")]
    cogs = sum(v for _, v in cost_lines)
    gross_profit = net_revenue - cogs
    expense_lines = [(c, exp(c)) for c in sorted(accounts) if c.startswith("6")]
    expenses = sum(v for _, v in expense_lines)
    net = gross_profit - expenses

    def named(items):
        return [dict(code=c, name_en=accounts[c].name_en, name_ur=accounts[c].name_ur, amount=v) for c, v in items if v]

    return dict(gross_sales=gross_sales, returns=returns, discounts=discounts, net_revenue=net_revenue,
                cost_of_sales=named(cost_lines), cogs=cogs, gross_profit=gross_profit,
                gross_margin=(gross_profit / net_revenue * 100).quantize(Decimal("0.1")) if net_revenue else ZERO,
                expenses=named(expense_lines), expense_total=expenses, net_profit=net,
                net_margin=(net / net_revenue * 100).quantize(Decimal("0.1")) if net_revenue else ZERO)


def balance_sheet(as_of=None):
    bals = account_balances(date_to=as_of)
    sections = {"asset": [], "liability": [], "equity": []}
    profit = ZERO
    for a in Account.objects.all():
        dr, cr = bals.get(a.code, (ZERO, ZERO))
        if a.type in ("income", "expense"):
            profit += cr - dr
            continue
        amt = dr - cr if a.type == "asset" else cr - dr
        if amt:
            sections[a.type].append(dict(code=a.code, name_en=a.name_en, name_ur=a.name_ur, amount=amt))
    sections["equity"].append(dict(code="P&L", name_en="Profit to date (unclosed)", name_ur="اب تک کا منافع", amount=profit))
    ta = sum(r["amount"] for r in sections["asset"])
    tl = sum(r["amount"] for r in sections["liability"])
    te = sum(r["amount"] for r in sections["equity"])
    return dict(assets=sections["asset"], liabilities=sections["liability"], equity=sections["equity"],
                total_assets=ta, total_liabilities=tl, total_equity=te, balanced=ta == tl + te)


def party_q(customer=None, supplier=None):
    q = Q()
    if customer:
        q &= Q(customer=customer, account__code=AR)
    if supplier:
        q &= Q(supplier=supplier, account__code=AP)
    return q
