"""Plain-dict serializers. Cost fields are included only when the user may see them."""
from decimal import Decimal

from ..services.common import ZERO, can


def n(v):
    return float(v) if isinstance(v, Decimal) else v


def user_dict(u):
    from ..services.common import PERMS
    return dict(id=u.id, username=u.username, first_name=u.first_name, last_name=u.last_name, name=u.display_name, name_ur=u.full_name_ur,
                role=u.role, language=u.language, theme=u.theme, is_active=u.is_active,
                perms=sorted(p for p in PERMS if u.is_superuser or u.role in PERMS[p]))


def sku_dict(s, user, levels=None, loose=None):
    p = s.product
    d = dict(id=s.id, sku=s.sku, barcode=s.barcode, product=p.id, name_en=p.name_en, name_ur=p.name_ur, brand=p.brand.name_en, brand_ur=p.brand.name_ur,
             category=p.category_id, category_code=p.category.code, kind=p.kind, finish=p.finish, illustration=p.illustration,
             shade_en=s.shade_name_en, shade_ur=s.shade_name_ur, shade_code=s.shade_code, swatch=s.swatch_hex,
             pack_en=s.pack_label_en, pack_ur=s.pack_label_ur, pack_size=n(s.pack_size), pack_unit=s.pack_unit,
             price=n(s.sale_price), painter_price=n(s.painter_price), contractor_price=n(s.contractor_price),
             reorder_level=n(s.reorder_level), is_active=s.is_active, is_favorite=s.is_favorite, track_lot=s.track_lot,
             coverage=n(p.coverage_sqft_per_litre))
    if levels is not None:
        d["stock"] = {str(k): n(v) for k, v in levels.items()}
        d["on_hand"] = n(sum(levels.values(), ZERO))
    if can(user, "view_cost"):
        d["cost_price"] = n(s.cost_price)
        d["avg_cost"] = n(s.avg_cost.quantize(Decimal("0.01")))
    return d


def customer_dict(c, balance=None):
    d = dict(id=c.id, name_en=c.name_en, name_ur=c.name_ur, phone=c.phone, address=c.address, kind=c.kind, price_tier=c.price_tier,
             credit_limit=n(c.credit_limit), payment_terms_days=c.payment_terms_days, is_active=c.is_active, notes=c.notes)
    if balance is not None:
        d["balance"] = n(balance)
    return d


def supplier_dict(s, balance=None):
    d = dict(id=s.id, name=s.name, name_ur=s.name_ur, phone=s.phone, address=s.address, payment_terms_days=s.payment_terms_days, is_active=s.is_active)
    if balance is not None:
        d["balance"] = n(balance)
    return d


def sale_dict(s, user, full=True):
    d = dict(id=s.id, number=s.number, date=s.date, customer=s.customer_id, customer_name=s.customer_name, customer_phone=s.customer_phone,
             location=s.location_id, cashier=s.cashier.display_name, subtotal=n(s.subtotal), discount_total=n(s.discount_total), tax_rate=n(s.tax_rate),
             tax_total=n(s.tax_total), total=n(s.total), paid_total=n(s.paid_total), tendered=n(s.tendered), change_given=n(s.change_given),
             credit_amount=n(s.credit_amount), returned_total=n(s.returned_total), note=s.note, price_tier=s.price_tier,
             quotation=s.quotation.number if s.quotation_id else None,
             status="returned" if s.returned_total and s.returned_total >= s.total else "partial_return" if s.returned_total else "credit" if s.credit_amount else "paid")
    if full:
        d["lines"] = [dict(id=l.id, sku=l.sku_id, code=l.sku.sku, name_en=l.name_en, name_ur=l.name_ur, qty=n(l.qty), unit_price=n(l.unit_price),
                           discount=n(l.discount), line_total=n(l.line_total), returned_qty=n(l.returned_qty), mix_job=l.mix_job.number if l.mix_job_id else None,
                           **({"unit_cost": n(l.unit_cost.quantize(Decimal("0.01")))} if can(user, "view_cost") else {}))
                      for l in s.lines.select_related("sku", "mix_job")]
        d["payments"] = [dict(method=p.method, amount=n(p.amount), reference=p.reference) for p in s.payments.all()]
        d["returns"] = [dict(id=r.id, number=r.number, date=r.date, total=n(r.total), refund_method=r.refund_method, reason=r.reason) for r in s.returns.all()]
        d["journal"] = s.journal.number if s.journal_id else None
        if s.customer_id:
            from ..services import ledger
            d["customer_balance"] = n(ledger.customer_balance(s.customer))
        if can(user, "view_cost"):
            d["cost_total"] = n(s.cost_total)
    return d


def quotation_dict(q, full=True):
    d = dict(id=q.id, number=q.number, date=q.date, valid_until=q.valid_until, customer=q.customer_id, customer_name=q.customer_name,
             customer_phone=q.customer_phone, site=q.site, status=q.status, subtotal=n(q.subtotal), discount_total=n(q.discount_total),
             tax_total=n(q.tax_total), total=n(q.total), note=q.note, user=q.user.display_name, items=q.lines.count(),
             sale=getattr(getattr(q, "sale", None), "number", None) if hasattr(q, "sale") else None)
    if full:
        d["lines"] = [dict(id=l.id, sku=l.sku_id, code=l.sku.sku, name_en=l.name_en, name_ur=l.name_ur, qty=n(l.qty), unit_price=n(l.unit_price),
                           discount=n(l.discount), line_total=n(l.line_total), swatch=l.sku.swatch_hex) for l in q.lines.select_related("sku")]
    return d


def journal_dict(e):
    return dict(id=e.id, number=e.number, date=e.date, memo=e.memo, source_type=e.source_type, source_id=e.source_id, source_no=e.source_no,
                reversal_of=e.reversal_of.number if e.reversal_of_id else None, user=e.created_by.display_name if e.created_by_id else "",
                lines=[dict(account=l.account.code, name_en=l.account.name_en, name_ur=l.account.name_ur, debit=n(l.debit), credit=n(l.credit),
                            party=(l.customer.name_en if l.customer_id else l.supplier.name if l.supplier_id else ""), memo=l.memo)
                       for l in e.lines.select_related("account", "customer", "supplier")],
                total=n(sum((l.debit for l in e.lines.all()), ZERO)))
