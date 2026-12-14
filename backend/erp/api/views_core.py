from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from ..models import AuditLog, Location, Role, ShopSettings, User
from ..services.common import BusinessError, audit, require
from .base import body, created, paginate
from .serial import n, user_dict


class LoginThrottle(AnonRateThrottle):
    rate = "10/min"
    scope = "login"


@api_view(["GET"])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def csrf(request):
    return Response({"ok": True})


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    from django.db import connection
    connection.ensure_connection()
    return Response({"ok": True, "db": "up"})


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginThrottle])
def login_view(request):
    d = body(request)
    user = authenticate(request, username=(d.get("username") or "").strip(), password=d.get("password") or "")
    if not user:
        audit(None, "login_failed", None, username=(d.get("username") or "")[:60])
        return Response({"detail": "Wrong username or password.", "code": "bad_login"}, status=400)
    login(request, user)
    audit(user, "login", user)
    return Response(user_dict(user))


@api_view(["POST"])
def logout_view(request):
    audit(request.user, "logout", request.user)
    logout(request)
    return Response({"ok": True})


@api_view(["GET", "PATCH"])
def me(request):
    u = request.user
    if request.method == "PATCH":
        d = body(request)
        if d.get("language") in ("en", "ur"):
            u.language = d["language"]
        if d.get("theme") in ("light", "dark", "system"):
            u.theme = d["theme"]
        if d.get("new_password"):
            if not u.check_password(d.get("current_password") or ""):
                raise BusinessError("Current password is wrong.", "bad_password")
            try:
                validate_password(d["new_password"], u)
            except ValidationError as e:
                raise BusinessError(" ".join(e.messages), "weak_password")
            u.set_password(d["new_password"])
            audit(u, "password_changed", u)
        u.save()
        if d.get("new_password"):
            from django.contrib.auth import update_session_auth_hash
            update_session_auth_hash(request, u)
    return Response(user_dict(u))


SETTINGS_FIELDS = ["name_en", "name_ur", "address_en", "address_ur", "phone", "tax_id", "receipt_footer_en", "receipt_footer_ur", "receipt_language",
                   "receipt_width", "tax_label", "tax_rate", "allow_negative_stock", "credit_limit_mode", "cashier_max_discount_pct", "fy_start_month",
                   "loose_paint_enabled", "batch_tracking"]


def settings_dict(s):
    d = {f: n(getattr(s, f)) for f in SETTINGS_FIELDS}
    d["logo"] = s.logo.url if s.logo else None
    d["fbr_integration_enabled"] = False
    d["locations"] = [dict(id=l.id, code=l.code, name_en=l.name_en, name_ur=l.name_ur, kind=l.kind) for l in Location.objects.filter(is_active=True)]
    return d


@api_view(["GET", "PATCH"])
def shop_settings(request):
    s = ShopSettings.get()
    if request.method == "PATCH":
        require(request.user, "settings")
        d = body(request)
        if "tax_rate" in d:
            from ..services.common import D
            r = D(d["tax_rate"], "tax rate")
            if r < 0 or r > 100:
                raise BusinessError("Tax rate must be between 0 and 100.", "bad_tax")
        if "cashier_max_discount_pct" in d:
            from ..services.common import D
            r = D(d["cashier_max_discount_pct"], "discount limit")
            if r < 0 or r > 100:
                raise BusinessError("Discount limit must be between 0 and 100.", "bad_discount")
        for f in SETTINGS_FIELDS:
            if f in d:
                setattr(s, f, d[f])
        try:
            s.full_clean()
        except ValidationError as e:
            raise BusinessError("; ".join(f"{k}: {' '.join(v)}" for k, v in e.message_dict.items()), "invalid")
        s.save()
        audit(request.user, "settings_changed", s, fields=[f for f in SETTINGS_FIELDS if f in d])
    return Response(settings_dict(s))


@api_view(["POST"])
def upload_logo(request):
    require(request.user, "settings")
    f = request.FILES.get("logo")
    if not f:
        raise BusinessError("Choose an image.", "no_file")
    if f.size > 2 * 1024 * 1024 or (f.content_type or "") not in ("image/png", "image/jpeg", "image/webp"):
        raise BusinessError("Logo must be a PNG, JPG or WebP under 2 MB.", "bad_file")
    s = ShopSettings.get()
    s.logo = f
    s.save()
    return Response(settings_dict(s))


@api_view(["GET", "POST"])
def users(request):
    require(request.user, "users")
    if request.method == "POST":
        d = body(request)
        username = (d.get("username") or "").strip()
        if not username or User.objects.filter(username__iexact=username).exists():
            raise BusinessError("Choose a unique username.", "bad_username")
        if d.get("role") not in Role.values:
            raise BusinessError("Choose a role.", "bad_role")
        try:
            validate_password(d.get("password") or "")
        except ValidationError as e:
            raise BusinessError(" ".join(e.messages), "weak_password")
        with transaction.atomic():
            u = User.objects.create_user(username=username, password=d["password"], first_name=d.get("first_name", ""), last_name=d.get("last_name", ""),
                                         role=d["role"], full_name_ur=d.get("name_ur", ""))
            audit(request.user, "user_created", u, role=u.role)
        return created(user_dict(u))
    return Response([user_dict(u) for u in User.objects.order_by("role", "username")])


@api_view(["PATCH"])
def user_detail(request, pk):
    require(request.user, "users")
    u = User.objects.get(pk=pk)
    d = body(request)
    if "role" in d:
        if d["role"] not in Role.values:
            raise BusinessError("Choose a role.", "bad_role")
        if u == request.user and d["role"] != Role.OWNER:
            raise BusinessError("You cannot remove your own owner role.", "self_demote")
        u.role = d["role"]
    if "is_active" in d:
        if u == request.user and not d["is_active"]:
            raise BusinessError("You cannot deactivate yourself.", "self_deactivate")
        u.is_active = bool(d["is_active"])
    for f in ("first_name", "last_name"):
        if f in d:
            setattr(u, f, d[f])
    if "name_ur" in d:
        u.full_name_ur = d["name_ur"]
    if d.get("password"):
        try:
            validate_password(d["password"], u)
        except ValidationError as e:
            raise BusinessError(" ".join(e.messages), "weak_password")
        u.set_password(d["password"])
    u.save()
    audit(request.user, "user_updated", u, fields=list(d.keys() - {"password"}), password_reset=bool(d.get("password")))
    return Response(user_dict(u))


@api_view(["GET"])
def audit_log(request):
    require(request.user, "audit")
    qs = AuditLog.objects.select_related("user").all()
    if request.query_params.get("action"):
        qs = qs.filter(action__icontains=request.query_params["action"])
    return paginate(request, qs, lambda a: dict(id=a.id, at=a.created_at, user=a.user.display_name if a.user else "—", action=a.action,
                                                object_type=a.object_type, object_id=a.object_id, detail=a.detail))
