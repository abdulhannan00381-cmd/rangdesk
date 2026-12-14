from decimal import Decimal

from django.conf import settings
from django.db import models

from .parties import Customer, Supplier

ZERO = Decimal("0")


class Account(models.Model):
    TYPES = [("asset", "Asset"), ("liability", "Liability"), ("equity", "Equity"), ("income", "Income"), ("expense", "Expense")]

    code = models.CharField(max_length=10, unique=True)
    name_en = models.CharField(max_length=100)
    name_ur = models.CharField(max_length=100, blank=True)
    type = models.CharField(max_length=10, choices=TYPES)
    is_expense_category = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["code"]

    def __str__(self):
        return f"{self.code} {self.name_en}"

    @property
    def normal_debit(self):
        return self.type in ("asset", "expense")


class JournalEntry(models.Model):
    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField(db_index=True)
    memo = models.CharField(max_length=255, blank=True)
    source_type = models.CharField(max_length=30, blank=True, db_index=True)
    source_id = models.BigIntegerField(null=True, blank=True)
    source_no = models.CharField(max_length=40, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    reversal_of = models.OneToOneField("self", null=True, blank=True, on_delete=models.PROTECT, related_name="reversed_by")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-date", "-id"]


class JournalLine(models.Model):
    entry = models.ForeignKey(JournalEntry, on_delete=models.CASCADE, related_name="lines")
    account = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="lines")
    debit = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    credit = models.DecimalField(max_digits=14, decimal_places=2, default=ZERO)
    customer = models.ForeignKey(Customer, null=True, blank=True, on_delete=models.PROTECT, related_name="journal_lines")
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT, related_name="journal_lines")
    memo = models.CharField(max_length=255, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(debit__gte=0) & models.Q(credit__gte=0), name="jl_non_negative"),
            models.CheckConstraint(condition=~(models.Q(debit__gt=0) & models.Q(credit__gt=0)), name="jl_one_side"),
        ]


class Expense(models.Model):
    number = models.CharField(max_length=30, unique=True)
    date = models.DateTimeField()
    category = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="expenses")
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    method = models.CharField(max_length=12, default="cash")
    memo = models.CharField(max_length=255, blank=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    journal = models.OneToOneField(JournalEntry, null=True, on_delete=models.PROTECT)
    client_ref = models.CharField(max_length=64, unique=True, null=True, blank=True)
