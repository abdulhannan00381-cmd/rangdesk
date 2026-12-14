from decimal import Decimal

from django.contrib.auth.models import AbstractUser
from django.db import models

ZERO = Decimal("0")


class Role(models.TextChoices):
    OWNER = "owner", "Owner / Admin"
    MANAGER = "manager", "Manager"
    CASHIER = "cashier", "Cashier"
    INVENTORY = "inventory", "Inventory staff"
    ACCOUNTANT = "accountant", "Accountant"


class User(AbstractUser):
    role = models.CharField(max_length=20, choices=Role.choices, default=Role.CASHIER)
    full_name_ur = models.CharField(max_length=120, blank=True)
    language = models.CharField(max_length=2, default="en")
    theme = models.CharField(max_length=10, default="system")

    @property
    def display_name(self):
        return self.get_full_name() or self.username


class ShopSettings(models.Model):
    """Singleton (pk=1) holding shop identity and business rules."""

    name_en = models.CharField(max_length=120, default="RangDesk")
    name_ur = models.CharField(max_length=120, default="رنگ ڈیسک")
    address_en = models.CharField(max_length=255, blank=True)
    address_ur = models.CharField(max_length=255, blank=True)
    phone = models.CharField(max_length=60, blank=True)
    tax_id = models.CharField(max_length=60, blank=True, help_text="Optional NTN/STRN, printed only")
    logo = models.ImageField(upload_to="logo/", blank=True, null=True)
    receipt_footer_en = models.CharField(max_length=255, blank=True)
    receipt_footer_ur = models.CharField(max_length=255, blank=True)
    receipt_language = models.CharField(max_length=2, default="bi", choices=[("en", "English"), ("ur", "Urdu"), ("bi", "Bilingual")])
    receipt_width = models.CharField(max_length=3, default="80", choices=[("80", "80 mm"), ("58", "58 mm"), ("a4", "A4")])
    tax_label = models.CharField(max_length=40, default="Tax")
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=ZERO, help_text="Percent applied on taxable amount; configured by the shop")
    allow_negative_stock = models.BooleanField(default=False)
    credit_limit_mode = models.CharField(max_length=10, default="override", choices=[("warn", "Warn only"), ("override", "Manager override required")])
    cashier_max_discount_pct = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("5"))
    fy_start_month = models.PositiveSmallIntegerField(default=7)
    loose_paint_enabled = models.BooleanField(default=False)
    batch_tracking = models.BooleanField(default=True)
    fbr_integration_enabled = models.BooleanField(default=False, editable=False, help_text="Not implemented; always off")
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Location(models.Model):
    code = models.CharField(max_length=20, unique=True)
    name_en = models.CharField(max_length=80)
    name_ur = models.CharField(max_length=80, blank=True)
    kind = models.CharField(max_length=10, choices=[("shop", "Shop"), ("godown", "Godown")], default="shop")
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.name_en


class AuditLog(models.Model):
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=60)
    object_type = models.CharField(max_length=60, blank=True)
    object_id = models.CharField(max_length=40, blank=True)
    detail = models.JSONField(default=dict, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class DocumentSequence(models.Model):
    prefix = models.CharField(max_length=10)
    year = models.PositiveIntegerField()
    last = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = [("prefix", "year")]


class Shift(models.Model):
    user = models.ForeignKey(User, on_delete=models.PROTECT, related_name="shifts")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    opened_at = models.DateTimeField()
    closed_at = models.DateTimeField(null=True, blank=True)
    opening_float = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    counted_cash = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    expected_cash = models.DecimalField(max_digits=14, decimal_places=2, null=True, blank=True)
    note = models.CharField(max_length=255, blank=True)

    @property
    def is_open(self):
        return self.closed_at is None
