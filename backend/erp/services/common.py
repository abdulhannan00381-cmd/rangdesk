"""Shared helpers: decimals, document numbers, audit, permission checks."""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

from django.contrib.auth import authenticate
from django.utils import timezone

from ..models import AuditLog, DocumentSequence, Role

ZERO = Decimal("0")
CENT = Decimal("0.01")


class BusinessError(Exception):
    """A rule violation the user can fix. Rendered as HTTP 400 with a stable code."""

    def __init__(self, message, code="invalid", status=400, extra=None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status = status
        self.extra = extra or {}


def D(value, field="value"):
    if value is None or value == "":
        return ZERO
    try:
        d = Decimal(str(value))
    except (InvalidOperation, ValueError):
        raise BusinessError(f"{field} must be a number", "bad_number")
    if not d.is_finite():
        raise BusinessError(f"{field} must be a number", "bad_number")
    return d


def money(value):
    return Decimal(value).quantize(CENT, rounding=ROUND_HALF_UP)


def local_now():
    return timezone.localtime()


def next_number(prefix, width=6, when=None):
    """Gap-free per-year document numbers, e.g. INV-2026-004218. Must run inside a transaction."""
    year = (when or local_now()).year
    seq, _ = DocumentSequence.objects.select_for_update().get_or_create(prefix=prefix, year=year)
    seq.last += 1
    seq.save(update_fields=["last"])
    return f"{prefix}-{year}-{seq.last:0{width}d}"


def audit(user, action, obj=None, **detail):
    AuditLog.objects.create(
        user=user if (user and user.is_authenticated) else None,
        action=action,
        object_type=obj.__class__.__name__ if obj is not None else "",
        object_id=str(getattr(obj, "pk", "") or ""),
        detail={k: (str(v) if isinstance(v, Decimal) else v) for k, v in detail.items()},
    )


# ---- Permissions ---------------------------------------------------------------------------
# Enforced server-side. "approval" means a cashier may do it only with a manager's credentials.
O, M, C, I, A = Role.OWNER, Role.MANAGER, Role.CASHIER, Role.INVENTORY, Role.ACCOUNTANT
PERMS = {
    "sell": {O, M, C, A},
    "discount_over_limit": {O, M},
    "refund": {O, M},
    "credit_override": {O, M},
    "view_cost": {O, M, I, A},
    "edit_catalog": {O, M},
    "edit_cost": {O, M},
    "stock_adjust": {O, M, I},
    "stock_receive": {O, M, I},
    "purchase_order": {O, M, I},
    "supplier_bills": {O, M, A},
    "supplier_pay": {O, M, A},
    "customers_edit": {O, M, C, A},
    "receive_payment": {O, M, C, A},
    "tinting": {O, M, C, I},
    "recipes_edit": {O, M, I},
    "journals": {O, A},
    "expenses": {O, M, A},
    "reports": {O, M, A},
    "reports_stock": {O, M, I, A},
    "settings": {O},
    "users": {O},
    "audit": {O},
    "quotations": {O, M, C, A},
}
APPROVABLE = {"discount_over_limit", "refund", "credit_override"}


def can(user, perm):
    return bool(user and user.is_authenticated and user.is_active and (user.is_superuser or user.role in PERMS[perm]))


def require(user, perm):
    if not can(user, perm):
        raise BusinessError("You do not have permission for this action.", "forbidden", status=403)


def resolve_approval(user, perm, approval):
    """Return the approving user (self if allowed, or a manager who entered their credentials)."""
    if can(user, perm):
        return user
    if perm in APPROVABLE and approval and approval.get("username") and approval.get("password"):
        approver = authenticate(username=approval["username"], password=approval["password"])
        if approver and can(approver, perm):
            audit(approver, "approval_granted", None, perm=perm, for_user=user.username)
            return approver
        raise BusinessError("Manager approval failed: wrong credentials or not a manager.", "approval_failed", status=403)
    raise BusinessError("This needs manager approval.", "approval_required", status=403, extra={"perm": perm})
