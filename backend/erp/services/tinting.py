"""Manual tinting. No machine integration: the operator enters colorant amounts.
Posting a mix deducts base + colorants once and parks the cost in 'Mixed paint awaiting sale'."""
from decimal import Decimal

from django.db import transaction

from ..models import SKU, Customer, Location, MixJob, MixJobLine, MovementKind, Product, ProductKind, Recipe, RecipeLine
from . import ledger, stock
from .common import ZERO, BusinessError, D, audit, local_now, money, next_number, require

ML_PER = {"L": Decimal("1000"), "ml": Decimal("1")}


def pack_litres(sku):
    if sku.pack_unit == "L":
        return sku.pack_size
    if sku.pack_unit == "ml":
        return sku.pack_size / 1000
    raise BusinessError(f"{sku.sku} is not measured in litres, so it cannot be a tint base.", "not_liquid")


def colorant_packs(sku, ml):
    """Convert ml of colorant to (fractional) packs of the colorant SKU."""
    if sku.product.kind != ProductKind.TINT:
        raise BusinessError(f"{sku.sku} is not a colorant.", "not_colorant")
    per = ML_PER.get(sku.pack_unit)
    if per is None:
        raise BusinessError(f"{sku.sku} must be measured in L or ml.", "bad_unit")
    return (Decimal(ml) / (sku.pack_size * per)).quantize(Decimal("0.0001"))


@transaction.atomic
def save_recipe(data, user, previous=None):
    require(user, "recipes_edit")
    product = Product.objects.filter(pk=data.get("base_product")).first() if data.get("base_product") else (previous.base_product if previous else None)
    if not product:
        raise BusinessError("Choose the base paint.", "bad_base")
    lines = []
    for raw in data.get("lines") or []:
        sku = SKU.objects.select_related("product").filter(pk=raw.get("colorant")).first()
        ml = D(raw.get("ml_per_litre"), "ml")
        if not sku or sku.product.kind != ProductKind.TINT:
            raise BusinessError("Each line needs a colorant.", "bad_colorant")
        if ml <= 0:
            raise BusinessError("Colorant amounts must be more than zero.", "bad_ml")
        lines.append((sku, ml))
    if not lines:
        raise BusinessError("Add at least one colorant.", "empty")
    name = (data.get("name_en") or (previous.name_en if previous else "")).strip()
    if not name:
        raise BusinessError("Give the recipe a name.", "name_required")
    if previous:
        Recipe.objects.filter(code=previous.code).update(is_current=False)
        code, version = previous.code, Recipe.objects.filter(code=previous.code).order_by("-version").first().version + 1
    else:
        code, version = next_number("RCP-T", width=4), 1
    customer = Customer.objects.filter(pk=data.get("customer")).first() if data.get("customer") else (previous.customer if previous else None)
    r = Recipe.objects.create(code=code, version=version, name_en=name[:100], name_ur=(data.get("name_ur") or (previous.name_ur if previous else ""))[:100],
                              base_product=product, customer=customer, preview_hex=(data.get("preview_hex") or "")[:7], note=(data.get("note") or "")[:255],
                              created_by=user)
    for sku, ml in lines:
        RecipeLine.objects.create(recipe=r, colorant=sku, ml_per_litre=ml)
    audit(user, "recipe_saved", r, code=code, version=version)
    return r


@transaction.atomic
def post_mix(data, user, *, when=None):
    """data: {base_sku, base_qty, recipe?, customer?, customer_name, shade_label, lines:[{colorant, ml}], location, price?}
    lines are the actual ml used for the whole batch (operator-entered or scaled from the recipe)."""
    require(user, "tinting")
    client_ref = (data.get("client_ref") or "").strip() or None
    if client_ref and MixJob.objects.filter(client_ref=client_ref).exists():
        return MixJob.objects.get(client_ref=client_ref)
    base = SKU.objects.select_related("product").filter(pk=data.get("base_sku"), is_active=True).first()
    if not base or base.product.kind != ProductKind.PAINT:
        raise BusinessError("Choose a paint base.", "bad_base")
    base_qty = D(data.get("base_qty") or 1, "base qty")
    if base_qty <= 0:
        raise BusinessError("Base quantity must be positive.", "bad_qty")
    location = Location.objects.filter(pk=data.get("location")).first() if data.get("location") else stock.default_location()
    recipe = Recipe.objects.filter(pk=data.get("recipe")).first() if data.get("recipe") else None
    customer = Customer.objects.filter(pk=data.get("customer")).first() if data.get("customer") else None
    when = when or local_now()
    job = MixJob.objects.create(number=next_number("MIX", width=5, when=when), date=when, location=location, base_sku=base, base_qty=base_qty, recipe=recipe,
                                recipe_label=f"{recipe.name_en} v{recipe.version}" if recipe else "Manual", customer=customer,
                                customer_name=(customer.name_en if customer else data.get("customer_name") or "")[:120],
                                shade_label=(data.get("shade_label") or (recipe.name_en if recipe else ""))[:100],
                                preview_hex=(data.get("preview_hex") or (recipe.preview_hex if recipe else ""))[:7], note=(data.get("note") or "")[:255],
                                operator=user, client_ref=client_ref)
    ref = {"type": "mix", "id": job.id, "no": job.number}
    cost = -stock.move(base, location, -base_qty, MovementKind.MIX_CONSUME, ref=ref, user=user, when=when, reason="Tint base").value
    any_line = False
    for raw in data.get("lines") or []:
        col = SKU.objects.select_related("product").filter(pk=raw.get("colorant")).first()
        ml = D(raw.get("ml"), "ml")
        if not col:
            raise BusinessError("Colorant not found.", "not_found")
        if ml < 0:
            raise BusinessError("Colorant ml cannot be negative.", "bad_ml")
        if ml == 0:
            continue
        packs = colorant_packs(col, ml)
        mv = stock.move(col, location, -packs, MovementKind.MIX_CONSUME, ref=ref, user=user, when=when, reason=f"{ml} ml colorant")
        MixJobLine.objects.create(job=job, colorant=col, ml=ml, unit_cost=mv.unit_cost)
        cost += -mv.value
        any_line = True
    if not any_line:
        raise BusinessError("Enter at least one colorant amount.", "empty")
    job.cost_total = cost
    job.suggested_price = money(D(data.get("price")) if data.get("price") not in (None, "") else base.sale_price * base_qty)
    job.journal = ledger.post(f"Tint mix {job.number} · {job.shade_label}", [dict(account=ledger.MIXED, debit=cost), dict(account=ledger.INVENTORY, credit=cost)],
                              date=when, source=ref, user=user)
    job.save(update_fields=["cost_total", "suggested_price", "journal"])
    audit(user, "mix_posted", job, cost=cost)
    return job


@transaction.atomic
def write_off_mix(job, user, reason):
    require(user, "stock_adjust")
    job = MixJob.objects.select_for_update().get(pk=job.pk)
    if job.status != "ready":
        raise BusinessError("Only unsold mixes can be written off.", "bad_status")
    if not (reason or "").strip():
        raise BusinessError("Enter a reason.", "reason_required")
    ledger.post(f"Write-off mix {job.number}: {reason}", [dict(account=ledger.STOCK_LOSS, debit=job.cost_total), dict(account=ledger.MIXED, credit=job.cost_total)],
                user=user, source={"type": "mix", "id": job.id, "no": job.number})
    job.status = "written_off"
    job.note = (job.note + " · " + reason)[:255]
    job.save(update_fields=["status", "note"])
    audit(user, "mix_written_off", job, reason=reason)
    return job
