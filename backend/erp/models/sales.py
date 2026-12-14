from decimal import Decimal

from django.conf import settings
from django.db import models

from .catalog import SKU
from .core import Location, Shift
from .ledger import JournalEntry
from .parties import Customer

ZERO = Decimal("0")
MONEY = dict(max_digits=14, decimal_places=2, default=ZERO)

PAYMENT_METHODS = [("cash", "Cash"), ("bank", "Bank transfer"), ("card", "Card"), ("jazzcash", "JazzCash"), ("easypaisa", "Easypaisa")]


class Sale(models.Model):
    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField(db_index=True)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT, related_name="sales")
    customer_name = models.CharField(max_length=120, blank=True, help_text="Snapshot / walk-in name")
    customer_phone = models.CharField(max_length=30, blank=True)
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    shift = models.ForeignKey(Shift, null=True, blank=True, on_delete=models.PROTECT, related_name="sales")
    cashier = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="sales")
    price_tier = models.CharField(max_length=12, default="retail")
    subtotal = models.DecimalField(**MONEY, help_text="Sum of qty x unit price, before discounts")
    discount_total = models.DecimalField(**MONEY)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=ZERO)
    tax_total = models.DecimalField(**MONEY)
    total = models.DecimalField(**MONEY)
    paid_total = models.DecimalField(**MONEY, help_text="Amount applied from payments (excludes change)")
    tendered = models.DecimalField(**MONEY)
    change_given = models.DecimalField(**MONEY)
    credit_amount = models.DecimalField(**MONEY, help_text="Added to customer khata")
    cost_total = models.DecimalField(**MONEY)
    returned_total = models.DecimalField(**MONEY)
    credit_override_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    discount_approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    note = models.CharField(max_length=255, blank=True)
    quotation = models.OneToOneField("erp.Quotation", null=True, blank=True, on_delete=models.PROTECT, related_name="sale")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True, help_text="Idempotency key from the till")
    journal = models.OneToOneField(JournalEntry, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    cogs_journal = models.OneToOneField(JournalEntry, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]


class SaleLine(models.Model):
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT, related_name="sale_lines")
    mix_job = models.OneToOneField("erp.MixJob", null=True, blank=True, on_delete=models.PROTECT, related_name="sale_line")
    name_en = models.CharField(max_length=200)
    name_ur = models.CharField(max_length=200, blank=True)
    qty = models.DecimalField(max_digits=12, decimal_places=3)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(**MONEY, help_text="Line discount amount")
    line_total = models.DecimalField(**MONEY, help_text="qty x price - discount")
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4, default=ZERO, help_text="Cost snapshot at sale time")
    returned_qty = models.DecimalField(max_digits=12, decimal_places=3, default=ZERO)


class Payment(models.Model):
    """Money applied to a sale at the till."""

    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name="payments")
    method = models.CharField(max_length=12, choices=PAYMENT_METHODS)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    reference = models.CharField(max_length=60, blank=True)


class CustomerReceipt(models.Model):
    """Khata payment received from a customer. Not revenue."""

    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField(db_index=True)
    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="receipts")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=12, choices=PAYMENT_METHODS)
    reference = models.CharField(max_length=60, blank=True)
    note = models.CharField(max_length=255, blank=True)
    shift = models.ForeignKey(Shift, null=True, blank=True, on_delete=models.PROTECT, related_name="receipts")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)


class SaleReturn(models.Model):
    """Credit note. Original invoice is never edited."""

    REFUND = [("cash", "Cash"), ("bank", "Bank transfer"), ("card", "Card"), ("jazzcash", "JazzCash"), ("easypaisa", "Easypaisa"), ("khata", "Credit to khata")]

    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField(db_index=True)
    sale = models.ForeignKey(Sale, on_delete=models.PROTECT, related_name="returns")
    refund_method = models.CharField(max_length=12, choices=REFUND)
    total = models.DecimalField(**MONEY)
    tax_total = models.DecimalField(**MONEY)
    cost_total = models.DecimalField(**MONEY, help_text="Cost put back into stock")
    reason = models.CharField(max_length=255)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    shift = models.ForeignKey(Shift, null=True, blank=True, on_delete=models.PROTECT, related_name="returns")
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)


class SaleReturnLine(models.Model):
    ret = models.ForeignKey(SaleReturn, on_delete=models.CASCADE, related_name="lines")
    sale_line = models.ForeignKey(SaleLine, on_delete=models.PROTECT, related_name="return_lines")
    qty = models.DecimalField(max_digits=12, decimal_places=3)
    amount = models.DecimalField(**MONEY)
    restock = models.BooleanField(default=True)


class Quotation(models.Model):
    STATUS = [("draft", "Draft"), ("sent", "Sent"), ("accepted", "Accepted"), ("converted", "Converted"), ("expired", "Expired"), ("cancelled", "Cancelled")]

    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField()
    valid_until = models.DateField()
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT, related_name="quotations")
    customer_name = models.CharField(max_length=120, blank=True)
    customer_phone = models.CharField(max_length=30, blank=True)
    site = models.CharField(max_length=200, blank=True, help_text="Project / site description")
    status = models.CharField(max_length=10, choices=STATUS, default="draft")
    price_tier = models.CharField(max_length=12, default="retail")
    subtotal = models.DecimalField(**MONEY)
    discount_total = models.DecimalField(**MONEY)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=ZERO)
    tax_total = models.DecimalField(**MONEY)
    total = models.DecimalField(**MONEY)
    note = models.CharField(max_length=500, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]


class QuotationLine(models.Model):
    quotation = models.ForeignKey(Quotation, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    name_en = models.CharField(max_length=200)
    name_ur = models.CharField(max_length=200, blank=True)
    qty = models.DecimalField(max_digits=12, decimal_places=3)
    unit_price = models.DecimalField(max_digits=12, decimal_places=2)
    discount = models.DecimalField(**MONEY)
    line_total = models.DecimalField(**MONEY)
