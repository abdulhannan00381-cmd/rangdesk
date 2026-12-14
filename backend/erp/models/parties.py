from decimal import Decimal

from django.db import models

ZERO = Decimal("0")


class Customer(models.Model):
    KINDS = [("retail", "Retail"), ("painter", "Painter"), ("contractor", "Contractor")]
    TIERS = [("retail", "Retail price"), ("painter", "Painter rate"), ("contractor", "Contractor rate")]

    name_en = models.CharField(max_length=120)
    name_ur = models.CharField(max_length=120, blank=True)
    phone = models.CharField(max_length=30, blank=True, db_index=True)
    address = models.CharField(max_length=255, blank=True)
    kind = models.CharField(max_length=12, choices=KINDS, default="retail")
    price_tier = models.CharField(max_length=12, choices=TIERS, default="retail")
    credit_limit = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    opening_balance = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO, help_text="Posted once as an opening journal")
    payment_terms_days = models.PositiveSmallIntegerField(default=30)
    is_active = models.BooleanField(default=True)
    notes = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name_en


class Supplier(models.Model):
    name = models.CharField(max_length=120)
    name_ur = models.CharField(max_length=120, blank=True)
    phone = models.CharField(max_length=30, blank=True)
    address = models.CharField(max_length=255, blank=True)
    opening_balance = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    payment_terms_days = models.PositiveSmallIntegerField(default=30)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.name
