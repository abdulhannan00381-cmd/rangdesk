from decimal import Decimal

from django.conf import settings
from django.db import models

from .catalog import SKU
from .core import Location
from .ledger import Account, JournalEntry
from .parties import Supplier
from .sales import PAYMENT_METHODS

ZERO = Decimal("0")
MONEY = dict(max_digits=14, decimal_places=2, default=ZERO)
QTY = dict(max_digits=16, decimal_places=4)


class PurchaseOrder(models.Model):
    STATUS = [("draft", "Draft"), ("ordered", "Ordered"), ("partial", "Partly received"), ("received", "Received"), ("cancelled", "Cancelled")]

    number = models.CharField(max_length=30, unique=True)
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="orders")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    date = models.DateTimeField()
    expected_date = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=STATUS, default="draft")
    note = models.CharField(max_length=255, blank=True)
    total = models.DecimalField(**MONEY)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]


class PurchaseOrderLine(models.Model):
    po = models.ForeignKey(PurchaseOrder, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    qty_ordered = models.DecimalField(**QTY)
    qty_received = models.DecimalField(**QTY, default=ZERO)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4)


class GoodsReceipt(models.Model):
    """Stock increases here, and only here, for purchases."""

    number = models.CharField(max_length=30, unique=True)
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="receipts")
    po = models.ForeignKey(PurchaseOrder, null=True, blank=True, on_delete=models.PROTECT, related_name="receipts")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    date = models.DateTimeField()
    supplier_ref = models.CharField(max_length=60, blank=True, help_text="Delivery challan no.")
    total = models.DecimalField(**MONEY)
    billed = models.BooleanField(default=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)

    class Meta:
        ordering = ["-date", "-id"]


class GoodsReceiptLine(models.Model):
    grn = models.ForeignKey(GoodsReceipt, on_delete=models.CASCADE, related_name="lines")
    po_line = models.ForeignKey(PurchaseOrderLine, null=True, blank=True, on_delete=models.PROTECT, related_name="receipt_lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    qty = models.DecimalField(**QTY)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4)
    lot_no = models.CharField(max_length=40, blank=True)
    expiry = models.DateField(null=True, blank=True)


class SupplierBill(models.Model):
    """Adds a payable only. Never changes stock."""

    number = models.CharField(max_length=30, unique=True)
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="bills")
    supplier_invoice_no = models.CharField(max_length=60, blank=True)
    date = models.DateTimeField()
    due_date = models.DateField(null=True, blank=True)
    grns = models.ManyToManyField(GoodsReceipt, blank=True, related_name="bills")
    goods_amount = models.DecimalField(**MONEY, help_text="Value of linked goods receipts")
    other_charges = models.DecimalField(**MONEY, help_text="Freight / loading, posted to an expense account")
    charges_account = models.ForeignKey(Account, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    total = models.DecimalField(**MONEY)
    paid = models.DecimalField(**MONEY)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-date", "-id"]


class SupplierPayment(models.Model):
    number = models.CharField(max_length=30, unique=True)
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="payments")
    bill = models.ForeignKey(SupplierBill, null=True, blank=True, on_delete=models.PROTECT, related_name="payments")
    date = models.DateTimeField()
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=12, choices=PAYMENT_METHODS)
    reference = models.CharField(max_length=60, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)


class PurchaseReturn(models.Model):
    number = models.CharField(max_length=30, unique=True)
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name="returns")
    location = models.ForeignKey(Location, on_delete=models.PROTECT)
    date = models.DateTimeField()
    reason = models.CharField(max_length=255)
    total = models.DecimalField(**MONEY, help_text="Supplier credit value")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT, related_name="+")


class PurchaseReturnLine(models.Model):
    ret = models.ForeignKey(PurchaseReturn, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    qty = models.DecimalField(**QTY)
    unit_cost = models.DecimalField(max_digits=14, decimal_places=4)


class StockTransfer(models.Model):
    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField()
    from_location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="+")
    to_location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="+")
    note = models.CharField(max_length=255, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)


class StockTransferLine(models.Model):
    transfer = models.ForeignKey(StockTransfer, on_delete=models.CASCADE, related_name="lines")
    sku = models.ForeignKey(SKU, on_delete=models.PROTECT)
    qty = models.DecimalField(**QTY)
