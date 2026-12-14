from decimal import Decimal

from django.conf import settings
from django.db import models

from .core import Location

ZERO = Decimal("0")


class Category(models.Model):
    code = models.CharField(max_length=20, unique=True)
    name_en = models.CharField(max_length=80)
    name_ur = models.CharField(max_length=80)
    sort = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort", "name_en"]

    def __str__(self):
        return self.name_en


class Brand(models.Model):
    name_en = models.CharField(max_length=80, unique=True)
    name_ur = models.CharField(max_length=80, blank=True)
    source_note = models.CharField(max_length=255, blank=True, help_text="Where the brand/product-family name was verified")

    def __str__(self):
        return self.name_en


class ProductKind(models.TextChoices):
    PAINT = "paint", "Paint"
    PREP = "prep", "Preparation"
    SOLVENT = "solvent", "Solvent"
    TINT = "tint", "Tint colorant"
    TOOL = "tool", "Tool"
    MIXED = "mixed", "Mixed / tinted paint"


class Product(models.Model):
    """A product family. Sellable units are SKUs (shade x pack variants)."""

    name_en = models.CharField(max_length=120)
    name_ur = models.CharField(max_length=120)
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="products")
    brand = models.ForeignKey(Brand, on_delete=models.PROTECT, related_name="products")
    kind = models.CharField(max_length=10, choices=ProductKind.choices, default=ProductKind.PAINT)
    finish = models.CharField(max_length=40, blank=True)
    illustration = models.CharField(max_length=10, default="can", choices=[("can", "Can"), ("bag", "Bag"), ("bottle", "Bottle"), ("tool", "Tool")])
    coverage_sqft_per_litre = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True, help_text="Editable estimate only")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name_en


class SKU(models.Model):
    UNITS = [("L", "litre"), ("ml", "millilitre"), ("kg", "kilogram"), ("g", "gram"), ("pc", "piece"), ("roll", "roll"), ("sheet", "sheet")]

    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="skus")
    sku = models.CharField(max_length=40, unique=True)
    barcode = models.CharField(max_length=40, unique=True)
    shade_name_en = models.CharField(max_length=60, blank=True)
    shade_name_ur = models.CharField(max_length=60, blank=True)
    shade_code = models.CharField(max_length=30, blank=True, help_text="Only an official/verified code; leave blank otherwise")
    swatch_hex = models.CharField(max_length=7, blank=True, help_text="Approximate screen preview only")
    pack_label_en = models.CharField(max_length=30)
    pack_label_ur = models.CharField(max_length=30, blank=True)
    pack_size = models.DecimalField(max_digits=10, decimal_places=3, help_text="Actual size of this pack")
    pack_unit = models.CharField(max_length=6, choices=UNITS)
    sale_price = models.DecimalField(max_digits=12, decimal_places=2)
    painter_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    contractor_price = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    cost_price = models.DecimalField(max_digits=12, decimal_places=2, default=ZERO, help_text="Last purchase / standard cost")
    avg_cost = models.DecimalField(max_digits=14, decimal_places=4, default=ZERO, help_text="Moving weighted-average cost (system maintained)")
    stock_value = models.DecimalField(max_digits=16, decimal_places=2, default=ZERO, help_text="Inventory value at cost, all locations (system maintained)")
    reorder_level = models.DecimalField(max_digits=10, decimal_places=3, default=ZERO)
    default_location = models.ForeignKey(Location, null=True, blank=True, on_delete=models.SET_NULL)
    is_active = models.BooleanField(default=True)
    is_favorite = models.BooleanField(default=False)
    track_lot = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["product__category__sort", "product__name_en", "shade_name_en", "pack_size"]
        constraints = [
            models.UniqueConstraint(fields=["product", "shade_name_en", "pack_label_en", "pack_size", "pack_unit"], name="uniq_variant"),
        ]

    def __str__(self):
        return f"{self.sku} {self.product.name_en} {self.shade_name_en} {self.pack_label_en}"

    def price_for(self, tier):
        if tier == "painter" and self.painter_price:
            return self.painter_price
        if tier == "contractor" and self.contractor_price:
            return self.contractor_price
        return self.sale_price


class StockLevel(models.Model):
    sku = models.ForeignKey(SKU, on_delete=models.CASCADE, related_name="levels")
    location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="levels")
    qty = models.DecimalField(max_digits=16, decimal_places=4, default=ZERO)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["sku", "location"], name="uniq_stock_level")]


class LooseBalance(models.Model):
    """Bulk (decanted) paint for an SKU's shade, measured in the SKU's pack unit (e.g. litres).
    Only used when loose paint is enabled. Sealed packs stay in StockLevel."""

    sku = models.ForeignKey(SKU, on_delete=models.CASCADE, related_name="loose")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    amount = models.DecimalField(max_digits=16, decimal_places=4, default=ZERO)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["sku", "location"], name="uniq_loose")]


class MovementKind(models.TextChoices):
    OPENING = "opening", "Opening stock"
    RECEIPT = "receipt", "Goods received"
    SALE = "sale", "Sale"
    SALE_RETURN = "sale_return", "Customer return"
    PURCHASE_RETURN = "purchase_return", "Return to supplier"
    DAMAGE = "damage", "Damage / leakage"
    ADJUSTMENT = "adjustment", "Adjustment"
    COUNT = "count", "Stock count"
    TRANSFER_IN = "transfer_in", "Transfer in"
    TRANSFER_OUT = "transfer_out", "Transfer out"
    MIX_CONSUME = "mix_consume", "Used in tint mix"
    MIX_OUTPUT = "mix_output", "Tint mix output"
    DECANT = "decant", "Opened for loose sale"


class StockMovement(models.Model):
    created_at = models.DateTimeField(db_index=True)
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT, related_name="movements")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    kind = models.CharField(max_length=20, choices=MovementKind.choices)
    qty = models.DecimalField(max_digits=16, decimal_places=4, help_text="Signed change")
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=ZERO)
    value = models.DecimalField(max_digits=16, decimal_places=2, default=ZERO, help_text="Signed change in inventory value; equals the ledger posting")
    balance_after = models.DecimalField(max_digits=16, decimal_places=4)
    ref_type = models.CharField(max_length=30, blank=True)
    ref_id = models.BigIntegerField(null=True, blank=True)
    ref_no = models.CharField(max_length=40, blank=True)
    reason = models.CharField(max_length=255, blank=True)
    lot_no = models.CharField(max_length=40, blank=True)
    expiry = models.DateField(null=True, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-created_at", "-id"]


class StockCount(models.Model):
    number = models.CharField(max_length=30, unique=True)
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    status = models.CharField(max_length=10, default="draft", choices=[("draft", "Draft"), ("posted", "Posted")])
    created_at = models.DateTimeField(auto_now_add=True)
    posted_at = models.DateTimeField(null=True, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    note = models.CharField(max_length=255, blank=True)


class StockCountLine(models.Model):
    count = models.ForeignKey(StockCount, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    system_qty = models.DecimalField(max_digits=16, decimal_places=4)
    counted_qty = models.DecimalField(max_digits=16, decimal_places=4)
