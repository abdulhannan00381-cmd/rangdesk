"""Base data every installation needs: chart of accounts, locations, categories, settings. No demo data."""
from ..models import Category, Location, ShopSettings
from . import ledger

CATEGORIES = [
    ("paints", "Paints", "پینٹ", 1),
    ("primers", "Primers & putty", "پرائمر و پٹی", 2),
    ("wood", "Wood finishes", "لکڑی کی فنشنگ", 3),
    ("thinners", "Thinners & tints", "تھنر و ٹنٹ", 4),
    ("tools", "Tools & accessories", "اوزار و لوازمات", 5),
]


def ensure_base():
    ledger.ensure_chart()
    ShopSettings.get()
    Location.objects.get_or_create(code="SHOP", defaults=dict(name_en="Shop", name_ur="دکان", kind="shop"))
    Location.objects.get_or_create(code="GODOWN", defaults=dict(name_en="Godown", name_ur="گودام", kind="godown"))
    for code, en, ur, sort in CATEGORIES:
        Category.objects.get_or_create(code=code, defaults=dict(name_en=en, name_ur=ur, sort=sort))
