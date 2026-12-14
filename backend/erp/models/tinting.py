from decimal import Decimal

from django.conf import settings
from django.db import models

from .catalog import SKU, Product
from .core import Location
from .ledger import JournalEntry
from .parties import Customer

ZERO = Decimal("0")


class Recipe(models.Model):
    """Operator-entered tint recipe. Amounts are ml of colorant per 1 litre of base.
    Editing creates a new version; old versions stay for history."""

    code = models.CharField(max_length=30, db_index=True, help_text="Stable code shared by all versions")
    version = models.PositiveIntegerField(default=1)
    name_en = models.CharField(max_length=100)
    name_ur = models.CharField(max_length=100, blank=True)
    base_product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="recipes")
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.SET_NULL, related_name="recipes")
    preview_hex = models.CharField(max_length=7, blank=True, help_text="Approximate on-screen preview only")
    note = models.CharField(max_length=255, blank=True)
    is_current = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["code", "version"], name="uniq_recipe_version")]
        ordering = ["name_en", "-version"]


class RecipeLine(models.Model):
    recipe = models.ForeignKey(Recipe, on_delete=models.CASCADE, related_name="lines")
    colorant = models.ForeignKey(SKU, on_delete=models.PROTECT)
    ml_per_litre = models.DecimalField(max_digits=10, decimal_places=2)


class MixJob(models.Model):
    """Posting deducts the base pack(s) and colorant ml from stock once.
    Cost moves to 'Mixed paint awaiting sale'; the sale line then takes COGS from it without touching stock again."""

    STATUS = [("ready", "Mixed, not sold"), ("sold", "Sold"), ("written_off", "Written off")]

    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField(db_index=True)
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    base_sku = models.ForeignKey(SKU, on_delete=models.PROTECT, related_name="mix_jobs")
    base_qty = models.DecimalField(max_digits=10, decimal_places=3, default=Decimal("1"))
    recipe = models.ForeignKey(Recipe, null=True, blank=True, on_delete=models.PROTECT, related_name="jobs")
    recipe_label = models.CharField(max_length=120, blank=True, help_text="Snapshot: name + version")
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT, related_name="mix_jobs")
    customer_name = models.CharField(max_length=120, blank=True)
    shade_label = models.CharField(max_length=100, blank=True)
    preview_hex = models.CharField(max_length=7, blank=True)
    cost_total = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    suggested_price = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    status = models.CharField(max_length=12, choices=STATUS, default="ready")
    note = models.CharField(max_length=255, blank=True)
    operator = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)

    class Meta:
        ordering = ["-date", "-id"]


class MixJobLine(models.Model):
    job = models.ForeignKey(MixJob, on_delete=models.CASCADE, related_name="lines")
    colorant = models.ForeignKey(SKU, on_delete=models.PROTECT)
    ml = models.DecimalField(max_digits=10, decimal_places=2)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=ZERO, help_text="Avg cost per colorant pack at mix time")
