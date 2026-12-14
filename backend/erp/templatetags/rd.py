from decimal import Decimal

from django import template
from django.utils import timezone
from django.utils.dateformat import format as dformat

register = template.Library()


@register.filter
def rs(v):
    if v in (None, ""):
        return ""
    d = Decimal(v)
    s = f"{d:,.2f}"
    return s[:-3] if s.endswith(".00") else s


@register.filter
def qty(v):
    if v in (None, ""):
        return ""
    d = Decimal(v).normalize()
    return f"{d:f}"


@register.filter
def local(v, fmt="d M Y, H:i"):
    if not v:
        return ""
    if hasattr(v, "tzinfo") and v.tzinfo:
        v = timezone.localtime(v)
    return dformat(v, fmt)
