"""Demo data: 60 SKUs and a year of shop activity, all posted through the real services
so stock, khata and the ledger reconcile. Prices are illustrative demo values, not market prices.
Brand names appear only where the product family was verified on the brand's own site (see docs/research-note.md)."""
import os
import random
import secrets
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from erp.models import (
    SKU, Brand, Category, Customer, Location, MixJob, MovementKind, Product, PurchaseOrder, Quotation, Role, Sale, Shift, ShopSettings, StockLevel,
    Supplier, User,
)
from erp.services import accounts, ledger, purchasing, sales, stock, tinting
from erp.services.common import BusinessError, money
from erp.services.setup import ensure_base

D = Decimal
Q, G, DR = ("Quarter (0.9 L)", "کوارٹر (0.9 لیٹر)", "0.9", "L"), ("Gallon (3.6 L)", "گیلن (3.6 لیٹر)", "3.6", "L"), ("Drum (18 L)", "ڈرم (18 لیٹر)", "18", "L")
LITRE = ("1 L", "1 لیٹر", "1", "L")
PC = ("Piece", "عدد", "1", "pc")

# (family_key, name_en, name_ur, category, brand_key, kind, finish, illustration, coverage)
FAMILIES = [
    ("emul", "Interior Emulsion", "اندرونی ایملشن", "paints", "gen", "paint", "Matt", "can", 110),
    ("ext", "Exterior Weather Coat", "بیرونی ویدر کوٹ", "paints", "gen", "paint", "Smooth", "can", 95),
    ("enamel", "Gloss Enamel", "گلوس اینامل", "paints", "gen", "paint", "Gloss", "can", 120),
    ("matt_en", "Matt Enamel", "میٹ اینامل", "paints", "gen", "paint", "Matt", "can", 115),
    ("dist", "Distemper", "ڈسٹمپر", "paints", "gen", "paint", "Flat", "can", 80),
    ("alu", "Aluminium Paint", "ایلومینیم پینٹ", "paints", "berger", "paint", "Metallic", "can", 130),
    ("redox", "Red Oxide Primer", "ریڈ آکسائیڈ پرائمر", "primers", "berger", "prep", "", "can", 100),
    ("under", "Synthetic UnderCoat", "سنتھیٹک انڈرکوٹ", "primers", "berger", "prep", "", "can", 105),
    ("wprim", "Wall Primer", "وال پرائمر", "primers", "gen", "prep", "", "can", 100),
    ("putty", "Wall Putty", "وال پٹی", "primers", "gen", "prep", "", "bag", None),
    ("sealer", "Sanding Sealer", "سینڈنگ سیلر", "wood", "berger", "prep", "", "can", 90),
    ("glacq", "Gloss Lacquer", "گلوس لیکر", "wood", "berger", "paint", "Gloss", "can", 90),
    ("mlacq", "Matt Lacquer", "میٹ لیکر", "wood", "berger", "paint", "Matt", "can", 90),
    ("varn", "Synthetic Clear Varnish", "سنتھیٹک کلیئر وارنش", "wood", "berger", "paint", "Clear", "can", 100),
    ("thin", "General Thinner", "جنرل تھنر", "thinners", "gen", "solvent", "", "bottle", None),
    ("lthin", "Lacquer Thinner", "لیکر تھنر", "thinners", "gen", "solvent", "", "bottle", None),
    ("turp", "Mineral Turpentine", "منرل تارپین", "thinners", "gen", "solvent", "", "bottle", None),
    ("tint", "Universal Colorant", "یونیورسل کلرنٹ", "thinners", "gen", "tint", "", "bottle", None),
    ("brush", "Paint Brush", "پینٹ برش", "tools", "gen", "tool", "", "tool", None),
    ("roller", "Paint Roller", "پینٹ رولر", "tools", "gen", "tool", "", "tool", None),
    ("tray", "Roller Tray", "رولر ٹرے", "tools", "gen", "tool", "", "tool", None),
    ("tape", "Masking Tape", "ماسکنگ ٹیپ", "tools", "gen", "tool", "", "tool", None),
    ("sand", "Sandpaper", "ریگمال", "tools", "gen", "tool", "", "tool", None),
    ("knife", "Putty Knife", "پٹی چاقو", "tools", "gen", "tool", "", "tool", None),
    ("scraper", "Paint Scraper", "کھرچنی", "tools", "gen", "tool", "", "tool", None),
    ("wbrush", "Wire Brush", "تار برش", "tools", "gen", "tool", "", "tool", None),
    ("sheet", "Plastic Drop Sheet", "پلاسٹک شیٹ", "tools", "gen", "tool", "", "tool", None),
    ("gloves", "Work Gloves", "دستانے", "tools", "gen", "tool", "", "tool", None),
]

# (family, shade_en, shade_ur, hex, pack, price, reorder, opening, weight)  -> exactly 60 SKUs
SKUS = [
    ("emul", "Off White", "آف وائٹ", "#EFE9DC", Q, 1250, 10, 30, 6), ("emul", "Off White", "آف وائٹ", "#EFE9DC", G, 4250, 14, 45, 14),
    ("emul", "Off White", "آف وائٹ", "#EFE9DC", DR, 19800, 3, 8, 3), ("emul", "Brilliant White", "برلینٹ وائٹ", "#FAFAF7", G, 4350, 14, 45, 12),
    ("emul", "Brilliant White", "برلینٹ وائٹ", "#FAFAF7", DR, 20200, 3, 8, 3), ("emul", "Pista", "پستہ", "#C9DDB0", G, 4450, 6, 18, 5),
    ("emul", "Peach", "پیچ", "#F3C9A8", G, 4450, 6, 16, 4), ("emul", "Sky Blue", "اسکائی بلیو", "#B9D7EA", G, 4450, 5, 14, 3),
    ("emul", "Light Grey", "ہلکا سرمئی", "#C9CBC8", G, 4450, 5, 14, 3),
    ("ext", "White", "سفید", "#F7F6F1", G, 6200, 8, 24, 6), ("ext", "White", "سفید", "#F7F6F1", DR, 29500, 2, 5, 2),
    ("ext", "Sandstone", "سینڈ اسٹون", "#D8C3A0", G, 6400, 5, 14, 3),
    ("enamel", "White", "سفید", "#F8F8F4", Q, 1350, 12, 36, 7), ("enamel", "White", "سفید", "#F8F8F4", G, 4900, 6, 18, 4),
    ("enamel", "Black", "سیاہ", "#1E1E1E", Q, 1350, 10, 30, 6), ("enamel", "Signal Red", "سگنل ریڈ", "#C0262D", Q, 1450, 6, 18, 3),
    ("enamel", "Oxford Blue", "آکسفورڈ بلیو", "#1F3A68", Q, 1450, 6, 18, 3), ("enamel", "Golden Brown", "گولڈن براؤن", "#8A5A2B", G, 5100, 4, 12, 2),
    ("matt_en", "White", "سفید", "#F4F3EE", G, 5300, 4, 12, 2),
    ("dist", "White", "سفید", "#F5F4EF", G, 1650, 10, 30, 5), ("dist", "White", "سفید", "#F5F4EF", DR, 7800, 3, 8, 2),
    ("dist", "Cream", "کریم", "#F1E6C8", G, 1700, 6, 18, 3),
    ("alu", "Silver", "سلور", "#B8BCBF", Q, 1150, 6, 18, 3),
    ("redox", "", "", "#8E3B2A", Q, 980, 12, 36, 7), ("redox", "", "", "#8E3B2A", G, 3450, 6, 18, 3),
    ("under", "White", "سفید", "#F2F1EC", G, 3900, 5, 15, 3),
    ("wprim", "White", "سفید", "#F3F2ED", G, 2650, 8, 24, 5), ("wprim", "White", "سفید", "#F3F2ED", DR, 12400, 2, 6, 2),
    ("putty", "", "", "#ECE8DF", ("Bag 5 kg", "بیگ 5 کلو", "5", "kg"), 850, 15, 45, 7),
    ("putty", "", "", "#ECE8DF", ("Bag 20 kg", "بیگ 20 کلو", "20", "kg"), 2900, 8, 24, 5),
    ("sealer", "", "", "#E3C48C", G, 3650, 4, 12, 2), ("glacq", "", "", "#E8C77E", Q, 1550, 5, 15, 2), ("mlacq", "", "", "#D9BD86", Q, 1550, 5, 15, 2),
    ("varn", "", "", "#C98F3A", Q, 1250, 6, 18, 3),
    ("thin", "", "", "#DDE5E8", LITRE, 520, 15, 45, 8), ("thin", "", "", "#DDE5E8", ("Gallon (3.6 L)", "گیلن (3.6 لیٹر)", "3.6", "L"), 1650, 6, 18, 3),
    ("lthin", "", "", "#E2E7EA", LITRE, 650, 8, 24, 3), ("turp", "", "", "#E9E4D3", LITRE, 480, 8, 24, 3),
    ("tint", "Black", "سیاہ", "#202020", LITRE, 2600, 2, 4, 0), ("tint", "White", "سفید", "#F7F7F7", LITRE, 2200, 2, 4, 0),
    ("tint", "Yellow Oxide", "پیلا آکسائیڈ", "#C99A2E", LITRE, 2800, 2, 4, 0), ("tint", "Red Oxide", "سرخ آکسائیڈ", "#9B3B26", LITRE, 2800, 2, 4, 0),
    ("tint", "Phthalo Blue", "نیلا", "#1F4FA0", LITRE, 3400, 2, 4, 0), ("tint", "Phthalo Green", "سبز", "#15775A", LITRE, 3400, 2, 4, 0),
    ("tint", "Lemon Yellow", "لیمن پیلا", "#F1D33B", LITRE, 3100, 2, 4, 0), ("tint", "Magenta", "میجنٹا", "#B3246A", LITRE, 3500, 2, 4, 0),
    ("brush", '1"', '1 انچ', "", PC, 160, 20, 60, 5), ("brush", '2"', '2 انچ', "", PC, 260, 25, 70, 9), ("brush", '4"', '4 انچ', "", PC, 520, 12, 36, 4),
    ("roller", '9"', '9 انچ', "", PC, 650, 10, 30, 6), ("roller", '4"', '4 انچ', "", PC, 320, 10, 30, 3), ("tray", "", "", "", PC, 380, 6, 18, 3),
    ("tape", '1" x 20 m', '1 انچ × 20 میٹر', "", ("Roll", "رول", "1", "roll"), 220, 25, 70, 7),
    ("sand", "120 grit", "120 گرٹ", "", ("Sheet", "شیٹ", "1", "sheet"), 45, 60, 200, 6), ("sand", "220 grit", "220 گرٹ", "", ("Sheet", "شیٹ", "1", "sheet"), 45, 60, 200, 5),
    ("knife", '4"', '4 انچ', "", PC, 280, 8, 24, 2), ("scraper", "", "", "", PC, 220, 8, 24, 2), ("wbrush", "", "", "", PC, 240, 8, 24, 2),
    ("sheet", "4 x 5 m", "4 × 5 میٹر", "", PC, 350, 10, 30, 3), ("gloves", "Pair", "جوڑا", "", PC, 120, 20, 60, 3),
]

SUPPLIER_FOR = {"paints": 0, "wood": 0, "primers": 1, "thinners": 2, "tools": 3}
SUPPLIERS = [("Al-Noor Paint Distributors", "النور پینٹ ڈسٹری بیوٹرز", "042-37000101", 30), ("Lahore Hardware Supply", "لاہور ہارڈویئر سپلائی", "042-37000202", 21),
             ("City Chemicals & Thinners", "سٹی کیمیکلز اینڈ تھنرز", "042-37000303", 15), ("Pak Tools Wholesale", "پاک ٹولز ہول سیل", "042-37000404", 15)]

CUSTOMERS = [  # name_en, name_ur, phone, kind, tier, limit, terms, weight
    ("Akram Painter", "اکرم پینٹر", "0300-1112233", "painter", "painter", 50000, 30, 10),
    ("Bilal Contractor", "بلال کنٹریکٹر", "0301-2223344", "contractor", "contractor", 250000, 45, 8),
    ("Nadeem Builders", "ندیم بلڈرز", "0302-3334455", "contractor", "contractor", 300000, 45, 6),
    ("Shafiq Painter", "شفیق پینٹر", "0303-4445566", "painter", "painter", 40000, 30, 6),
    ("Sana Interiors", "ثنا انٹیریئرز", "0304-5556677", "contractor", "contractor", 150000, 30, 4),
    ("Usman Traders", "عثمان ٹریڈرز", "0305-6667788", "retail", "retail", 30000, 30, 3),
    ("Rashid Painter", "راشد پینٹر", "0306-7778899", "painter", "painter", 35000, 30, 4),
    ("Kamran Electric & Paint", "کامران الیکٹرک اینڈ پینٹ", "0307-8889900", "retail", "retail", 20000, 15, 2),
    ("Faisal Home Works", "فیصل ہوم ورکس", "0308-9990011", "contractor", "contractor", 120000, 30, 3),
    ("Zubair Painter", "زبیر پینٹر", "0309-1212121", "painter", "painter", 25000, 30, 3),
    ("Mrs. Ayesha Khan", "مسز عائشہ خان", "0321-3434343", "retail", "retail", 0, 0, 1),
    ("Dr. Haroon Clinic", "ڈاکٹر ہارون کلینک", "0322-5656565", "retail", "retail", 0, 0, 1),
]

MONTH_FACTOR = [0.92, 0.86, 1.1, 1.0, 1.2, 1.3, 0.88, 0.8, 1.04, 1.38, 1.52, 1.08]
METHOD_W = [("cash", 62), ("bank", 12), ("card", 6), ("jazzcash", 12), ("easypaisa", 8)]


def at(d, h, m=0):
    # Demo history must never sit in the future (e.g. "today 16:00" when seeding at 08:00).
    return min(timezone.make_aware(datetime.combine(d, time(h, m))), timezone.now() - timedelta(minutes=2))


class Command(BaseCommand):
    help = "Load demo data (60 SKUs + a year of activity). For demos only; refuses to run without DJANGO_DEBUG unless --force."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true")
        parser.add_argument("--days", type=int, default=0, help="Days of history (default: since 1 January)")
        parser.add_argument("--seed", type=int, default=7)

    def handle(self, *args, **opts):
        if not settings.DEBUG and not opts["force"]:
            raise CommandError("Demo data is for development. Set DJANGO_DEBUG=1 or pass --force.")
        if SKU.objects.exists():
            self.stdout.write("Demo data already present; nothing to do.")
            return
        self.rng = random.Random(opts["seed"])
        now = timezone.localtime()
        self.now_hour = now.hour + now.minute / 60  # never create records in the future
        today = timezone.localdate()
        start = today - timedelta(days=opts["days"]) if opts["days"] else today.replace(month=1, day=1)
        with transaction.atomic():
            ensure_base()
            self.users = self.make_users()
            self.shop = Location.objects.get(code="SHOP")
            self.godown = Location.objects.get(code="GODOWN")
            self.make_catalog()
            self.make_parties()
            self.opening(start)
        self.simulate(start, today)
        with transaction.atomic():
            self.finishing_touches(today)
        tb = ledger.trial_balance()
        self.stdout.write(self.style.SUCCESS(
            f"Seeded {SKU.objects.count()} SKUs, {Sale.objects.count()} invoices. Trial balance Dr {tb['total_debit']:,} = Cr {tb['total_credit']:,} "
            f"({'balanced' if tb['balanced'] else 'NOT BALANCED'})."))

    # ---- setup ---------------------------------------------------------------------------
    def make_users(self):
        pw_env = os.environ.get("DEMO_PASSWORD")
        people = [("owner", "Haris", "Raza", "حارث رضا", Role.OWNER), ("manager", "Imran", "Ali", "عمران علی", Role.MANAGER),
                  ("cashier", "Salman", "Ahmed", "سلمان احمد", Role.CASHIER), ("stock", "Kashif", "Mehmood", "کاشف محمود", Role.INVENTORY),
                  ("accounts", "Rabia", "Noor", "رابعہ نور", Role.ACCOUNTANT)]
        out, lines = {}, []
        for username, fn, ln, ur, role in people:
            pw = pw_env or secrets.token_urlsafe(9)
            u = User.objects.filter(username=username).first()
            if u:
                lines.append(f"  {username:<9} {role:<11} (existing account, password unchanged)")
            else:
                u = User.objects.create_user(username=username, password=pw, first_name=fn, last_name=ln, full_name_ur=ur, role=role,
                                             is_staff=role == Role.OWNER, is_superuser=role == Role.OWNER)
                lines.append(f"  {username:<9} {role:<11} {'(DEMO_PASSWORD)' if pw_env else pw}")
            out[role] = u
        self.stdout.write("Demo users (change or deactivate before real use):\n" + "\n".join(lines))
        return out

    def make_catalog(self):
        cats = {c.code: c for c in Category.objects.all()}
        berger, _ = Brand.objects.get_or_create(name_en="Berger", defaults=dict(
            name_ur="برجر", source_note="Product family name verified on berger.com.pk product pages; prices and pack sizes here are demo values."))
        gen, _ = Brand.objects.get_or_create(name_en="Generic (demo)", defaults=dict(name_ur="عام (ڈیمو)", source_note="Unbranded demo item."))
        brands = {"berger": berger, "gen": gen}
        fam = {}
        for key, en, ur, cat, b, kind, finish, illus, cov in FAMILIES:
            fam[key] = Product.objects.create(name_en=en, name_ur=ur, category=cats[cat], brand=brands[b], kind=kind, finish=finish, illustration=illus,
                                              coverage_sqft_per_litre=cov)
        self.skus, self.weights = [], []
        counters = {}
        for key, sen, sur, hexv, pack, price, reorder, opening, weight in SKUS:
            p = fam[key]
            counters[key] = counters.get(key, 0) + 1
            code = f"{key.upper()[:5]}-{counters[key]:02d}"
            price = D(price)
            cost = money(price * D(self.rng.choice(["0.74", "0.76", "0.77", "0.78", "0.79"])))
            painter = money(price * D("0.96")) if p.kind in ("paint", "prep") else None
            contractor = money(price * D("0.93")) if p.kind in ("paint", "prep") else None
            s = SKU.objects.create(product=p, sku=code, barcode=f"89{len(self.skus) + 1:05d}{self.rng.randint(10000, 99999)}", shade_name_en=sen, shade_name_ur=sur,
                                   swatch_hex=hexv, pack_label_en=pack[0], pack_label_ur=pack[1], pack_size=D(pack[2]), pack_unit=pack[3], sale_price=price,
                                   painter_price=painter, contractor_price=contractor, cost_price=cost, reorder_level=reorder,
                                   is_favorite=weight >= 7, track_lot=p.kind in ("paint", "prep"), default_location=self.shop)
            s._opening, s._weight = opening, weight
            self.skus.append(s)
            self.weights.append(weight)
        assert len(self.skus) == 60, len(self.skus)
        self.colorants = [s for s in self.skus if s.product.kind == "tint"]

    def make_parties(self):
        self.suppliers = [Supplier.objects.create(name=n, name_ur=u, phone=p, payment_terms_days=t, address="Lahore") for n, u, p, t in SUPPLIERS]
        self.customers, self.cust_w = [], []
        for en, ur, phone, kind, tier, limit, terms, w in CUSTOMERS:
            c = Customer.objects.create(name_en=en, name_ur=ur, phone=phone, kind=kind, price_tier=tier, credit_limit=limit, payment_terms_days=terms or 30,
                                        address="Lahore")
            self.customers.append(c)
            self.cust_w.append(w)

    def opening(self, start):
        when = at(start, 8)
        owner = self.users[Role.OWNER]
        ledger.post("Owner's capital introduced", [dict(account=ledger.BANK, debit=D(3000000)), dict(account=ledger.CAPITAL, credit=D(3000000))],
                    date=when, user=owner, source={"type": "opening"})
        ledger.post("Shop fittings, shelving & tint dispenser rack", [dict(account=ledger.FIXED, debit=D(1150000)), dict(account=ledger.BANK, credit=D(1150000))],
                    date=when, user=owner, source={"type": "opening"})
        ledger.post("Opening cash float", [dict(account=ledger.CASH, debit=D(50000)), dict(account=ledger.BANK, credit=D(50000))], date=when, user=owner,
                    source={"type": "opening"})
        items = []
        for s in self.skus:
            qty = D(s._opening)
            if s.product.kind == "tint":
                qty = D(4)
            items.append((s, qty, s.cost_price))
        accounts.opening_stock(items, self.shop, owner, when=when)
        godown = [(s, D(max(2, s._opening // 3)), s.cost_price) for s in self.skus if s.pack_label_en.startswith(("Drum", "Bag 20"))]
        gv = sum((stock.move(s, self.godown, q, MovementKind.OPENING, unit_cost=c, user=owner, when=when, ref={"type": "opening", "no": "OPENING"}).value
                  for s, q, c in godown), D(0))
        ledger.post("Opening stock (godown)", [dict(account=ledger.INVENTORY, debit=gv), dict(account=ledger.OPENING, credit=gv)], date=when, user=owner,
                    source={"type": "opening"})
        for c, amt in zip(self.customers[:4], (12000, 35000, 48000, 6500)):
            accounts.opening_customer_balance(c, D(amt), owner, when=when)
        accounts.opening_supplier_balance(self.suppliers[0], D(180000), owner, when=when)

    # ---- daily simulation ----------------------------------------------------------------
    def simulate(self, start, today):
        rng = self.rng
        cashier, manager, stock_u, owner, acct = (self.users[r] for r in (Role.CASHIER, Role.MANAGER, Role.INVENTORY, Role.OWNER, Role.ACCOUNTANT))
        self.pending_grn, self.pending_bill, self.pending_pay = [], [], []
        self.recipes = []
        d = start
        n_sales = 0
        while d <= today:
            is_today = d == today
            if is_today and self.now_hour < 11:  # too early today for a believable day's trading: stop at yesterday
                break
            with transaction.atomic():
                if d.weekday() == 6 and not is_today:  # Sunday: closed
                    d += timedelta(days=1)
                    continue
                shifts = {u: Shift.objects.create(user=u, location=self.shop, opened_at=at(d, 9, 5), opening_float=D(5000)) for u in (cashier, manager)}
                if not self.recipes:  # first open day (the start date may be a closed Sunday)
                    self.make_recipes(stock_u, at(d, 9, 30))
                self.monthly(d, owner, acct)
                self.purchasing_cycle(d, stock_u, acct, manager)
                factor = MONTH_FACTOR[d.month - 1] * (0.75 if d.weekday() == 4 else 1.15 if d.weekday() == 5 else 1)
                count = max(1, int(rng.gauss(9 * factor, 2.4)))
                if is_today:
                    count = max(3, count // 2)
                hours = sorted(rng.uniform(9.6, 20.6 if not is_today else min(16.2, self.now_hour - 0.3)) for _ in range(count))
                for h in hours:
                    when = at(d, int(h), int((h % 1) * 60))
                    user = cashier if rng.random() < 0.78 else manager
                    sale = self.random_sale(when, user, stock_u)
                    if sale:
                        n_sales += 1
                        if rng.random() < 0.012 and not is_today:
                            self.random_return(sale, manager, when + timedelta(minutes=rng.randint(30, 240)))
                self.khata_collections(d, cashier, is_today)
                if rng.random() < 0.05:
                    self.damage(d, stock_u)
                for u, sh in shifts.items():
                    if is_today:
                        continue
                    summ = sales.shift_summary(sh)
                    diff = D(rng.choice([0, 0, 0, 0, 0, -50, -100, 20, -230, 100]))
                    sales.close_shift(sh, u, max(D(0), summ["expected_cash"] + diff), when=at(d, 21, 10))
                    if summ["expected_cash"] > 5000 and rng.random() < 0.85:
                        accounts.transfer_money({"from": "cash", "to": "bank", "amount": summ["expected_cash"] - D(5000), "memo": "Daily deposit"}, owner,
                                                when=at(d, 21, 20))
            d += timedelta(days=1)
            if d.day == 1:
                self.stdout.write(f"  … {d:%b %Y}: {n_sales} invoices so far")

    def pick_sku(self, kinds=None):
        while True:
            s = self.rng.choices(self.skus, weights=self.weights)[0]
            if kinds is None or s.product.kind in kinds:
                return s

    def random_sale(self, when, user, stock_u):
        rng = self.rng
        customer = rng.choices(self.customers, weights=self.cust_w)[0] if rng.random() < 0.36 else None
        lines, used = [], set()
        for _ in range(rng.choices([1, 2, 3, 4, 5], weights=[30, 30, 20, 12, 8])[0]):
            s = self.pick_sku()
            if s.id in used:
                continue
            used.add(s.id)
            if s.product.kind == "tool":
                qty = rng.choice([1, 1, 2, 3, 5]) if s.pack_unit != "sheet" else rng.choice([2, 4, 5, 10])
            elif s.pack_label_en.startswith("Drum"):
                qty = 1
            else:
                qty = rng.choices([1, 2, 3, 4, 6], weights=[45, 28, 12, 9, 6])[0] * (2 if customer and customer.kind == "contractor" else 1)
            have = stock.on_hand(s, self.shop)
            if have < qty:
                continue
            disc = D(0)
            if customer and customer.kind != "retail" and rng.random() < 0.3:
                disc = money(qty * s.price_for(customer.price_tier) * D(rng.choice(["0.02", "0.03", "0.04"])))
            lines.append(dict(sku=s.id, qty=qty, discount=str(disc)))
        mix = None
        if rng.random() < 0.18 and self.recipes:
            mix = self.make_mix(when - timedelta(minutes=12), stock_u, customer)
            if mix:
                lines.append(dict(mix_job=mix.id, unit_price=str(mix.suggested_price)))
        if not lines:
            return None
        payload = dict(customer=customer.id if customer else None, lines=lines, location=self.shop.id)
        priced, totals = sales.price_cart(lines, tier=customer.price_tier if customer else "retail", tax_rate=D(0))
        total = totals["total"]
        method = rng.choices([m for m, _ in METHOD_W], weights=[w for _, w in METHOD_W])[0]
        pay = total
        if customer and customer.credit_limit > 0 and rng.random() < 0.55:
            bal = ledger.customer_balance(customer)
            room = customer.credit_limit - bal
            if room > 0:
                pay = max(D(0), total - min(room, money(total * D(rng.choice(["0.3", "0.5", "0.7", "1"])))))
                pay = D(int(pay / 500) * 500)
        if method == "cash" and pay > 0 and rng.random() < 0.5:
            tender = D((int(pay / 1000) + 1) * 1000)
        else:
            tender = pay
        payload["payments"] = [dict(method=method, amount=str(tender))] if tender > 0 else []
        try:
            return sales.create_sale(payload, user, when=when, require_shift=False)
        except BusinessError as e:
            if mix:
                MixJob.objects.filter(pk=mix.pk).update(status="ready")
            if e.code in ("insufficient_stock", "approval_required"):
                return None
            raise

    def make_recipes(self, user, when):
        emul = Product.objects.get(name_en="Interior Emulsion")
        c = {s.shade_name_en: s for s in self.colorants}
        defs = [("Pista Green", "پستہ سبز", "#BFD8A5", [("Phthalo Green", 1.6), ("Lemon Yellow", 2.2), ("Black", 0.2)], [("Phthalo Green", 1.4), ("Lemon Yellow", 2.4), ("Black", 0.2)]),
                ("Soft Peach", "ہلکا پیچ", "#F2C6A4", [("Red Oxide", 1.2), ("Yellow Oxide", 2.6)], None),
                ("Ash Grey", "ایش گرے", "#BEC1BE", [("Black", 1.1), ("Phthalo Blue", 0.15)], [("Black", 1.3), ("Phthalo Blue", 0.1)]),
                ("Sky Mist", "اسکائی مسٹ", "#BFD6E6", [("Phthalo Blue", 1.4), ("Black", 0.1)], None),
                ("Ivory Cream", "آئیوری کریم", "#F1E4C3", [("Yellow Oxide", 1.6), ("Red Oxide", 0.2)], None),
                ("Rose Blush", "روز بلش", "#E9B9BE", [("Magenta", 1.2), ("Yellow Oxide", 0.4)], None)]
        for en, ur, hexv, v1, v2 in defs:
            r = tinting.save_recipe(dict(name_en=en, name_ur=ur, base_product=emul.id, preview_hex=hexv,
                                         lines=[dict(colorant=c[n].id, ml_per_litre=ml) for n, ml in v1]), user)
            if v2:
                r = tinting.save_recipe(dict(name_en=en, name_ur=ur, preview_hex=hexv, note="Slightly adjusted after customer feedback",
                                             lines=[dict(colorant=c[n].id, ml_per_litre=ml) for n, ml in v2]), user, previous=r)
            self.recipes.append(r)

    def make_mix(self, when, user, customer):
        rng = self.rng
        recipe = rng.choice(self.recipes)
        bases = [s for s in self.skus if s.product.name_en == "Interior Emulsion" and s.shade_name_en == "Brilliant White"]
        base = bases[0] if rng.random() < 0.75 else bases[1]
        if stock.on_hand(base, self.shop) < 1:
            return None
        litres = base.pack_size
        lines = [dict(colorant=l.colorant_id, ml=str((l.ml_per_litre * litres).quantize(D("0.1")))) for l in recipe.lines.all()]
        for l in recipe.lines.all():
            if stock.on_hand(l.colorant, self.shop) < tinting.colorant_packs(l.colorant, l.ml_per_litre * litres):
                return None
        price = money(base.sale_price + (D(350) if litres < 10 else D(1400)))
        try:
            return tinting.post_mix(dict(base_sku=base.id, base_qty=1, recipe=recipe.id, customer=customer.id if customer else None, lines=lines,
                                         location=self.shop.id, price=str(price)), user, when=when)
        except BusinessError:
            return None

    def random_return(self, sale, manager, when):
        line = self.rng.choice(list(sale.lines.all()))
        if line.mix_job_id:
            return
        qty = D(1) if line.qty >= 1 else line.qty
        method = "khata" if sale.customer_id and sale.credit_amount else "cash"
        try:
            sales.create_return(sale, dict(lines=[dict(sale_line=line.id, qty=str(qty), restock=self.rng.random() < 0.8)], refund_method=method,
                                           reason=self.rng.choice(["Wrong shade picked", "Extra quantity, unopened", "Customer changed mind", "Dented can"])),
                                manager, when=when)
        except BusinessError:
            pass

    def khata_collections(self, d, cashier, is_today):
        rng = self.rng
        for c in self.customers:
            if rng.random() > (0.07 if not is_today else 0.04):
                continue
            bal = ledger.customer_balance(c)
            if bal <= 1000:
                continue
            amt = D(int(bal * D(rng.choice(["0.3", "0.5", "0.6", "0.8", "1"])) / 500) * 500) or bal
            sales.receive_payment(dict(customer=c.id, amount=str(amt), method=rng.choice(["cash", "cash", "bank", "jazzcash"]), note="Khata payment"),
                                  cashier, when=at(d, rng.randint(11, 19), rng.randint(0, 59)))

    def damage(self, d, user):
        s = self.pick_sku(kinds=("paint", "prep", "solvent"))
        if stock.on_hand(s, self.shop) >= 1:
            stock.adjust(s, self.shop, D(-1), MovementKind.DAMAGE, self.rng.choice(["Leaking can", "Dented, lid broken", "Dried / skinned"]), user,
                         when=at(d, 18))

    def monthly(self, d, owner, acct):
        exp = {a.code: a for a in ledger.Account.objects.filter(is_expense_category=True)}
        rng = self.rng
        if d.day <= 2 and not getattr(self, f"_paid_{d.year}_{d.month}", False):
            setattr(self, f"_paid_{d.year}_{d.month}", True)
            accounts.record_expense(dict(category=exp["6000"].id, amount=45000, method="bank", memo="Shop rent"), acct, when=at(d, 10))
            accounts.record_expense(dict(category=exp["6010"].id, amount=38000, method="cash", memo="Staff salaries"), acct, when=at(d, 10, 30))
            accounts.owner_drawing(dict(amount=20000, method="bank", memo="Household"), owner, when=at(d, 11))
        if d.day == 6:
            accounts.record_expense(dict(category=exp["6020"].id, amount=rng.randint(85, 125) * 100, method="bank", memo="LESCO electricity"), acct, when=at(d, 12))
        if d.weekday() == 2:
            accounts.record_expense(dict(category=exp["6030"].id, amount=rng.randint(10, 22) * 100, method="cash", memo="Loader / rickshaw"), acct, when=at(d, 13))
        if d.day == 20:
            accounts.record_expense(dict(category=exp["6090"].id, amount=rng.randint(30, 60) * 100, method="cash", memo="Tea, cleaning, stationery"), acct,
                                    when=at(d, 17))
            accounts.record_expense(dict(category=exp["6050"].id, amount=rng.randint(4, 9) * 100, method="bank", memo="Wallet & card charges"), acct, when=at(d, 17, 5))

    def purchasing_cycle(self, d, stock_u, acct, manager):
        rng = self.rng
        # receive POs placed two days ago
        for po, due in list(self.pending_grn):
            if due <= d:
                self.pending_grn.remove((po, due))
                partial = rng.random() < 0.15
                lines = []
                for l in po.lines.select_related("sku"):
                    open_qty = l.qty_ordered - l.qty_received
                    if open_qty <= 0:
                        continue
                    q = open_qty if not partial else ((open_qty * D("0.6")).quantize(D("1")) or open_qty)
                    lines.append(dict(po_line=l.id, qty=str(q), lot_no=f"L{d:%y%m}{rng.randint(100, 999)}" if l.sku.track_lot else ""))
                if not lines:
                    continue
                grn = purchasing.receive_goods(dict(po=po.id, lines=lines, supplier_ref=f"DC-{rng.randint(1000, 9999)}"), stock_u, when=at(d, 11, 15))
                self.pending_bill.append((grn, d + timedelta(days=rng.randint(1, 4))))
                if partial and any(l.qty_ordered > l.qty_received for l in po.lines.all()):
                    self.pending_grn.append((po, d + timedelta(days=3)))
        for grn, due in list(self.pending_bill):
            if due <= d:
                self.pending_bill.remove((grn, due))
                charges = rng.choice([0, 0, 0, 800, 1500])
                bill = purchasing.create_bill(dict(supplier=grn.supplier_id, grns=[grn.id], supplier_invoice_no=f"SI-{rng.randint(10000, 99999)}",
                                                   other_charges=charges, due_date=str(d + timedelta(days=grn.supplier.payment_terms_days))), acct, when=at(d, 15))
                self.pending_pay.append((bill, d + timedelta(days=grn.supplier.payment_terms_days + rng.randint(-5, 8))))
        for bill, due in list(self.pending_pay):
            if due <= d:
                self.pending_pay.remove((bill, due))
                purchasing.pay_supplier(dict(supplier=bill.supplier_id, bill=bill.id, amount=str(bill.total - bill.paid), method="bank",
                                             reference=f"IBFT {rng.randint(100000, 999999)}"), acct, when=at(d, 16))
        # reorder on Mondays and Thursdays
        if d.weekday() in (0, 3):
            by_sup = {}
            for r in purchasing.reorder_suggestions():
                if r["incoming"] > 0:
                    continue
                s = next(x for x in self.skus if x.id == r["sku"])
                qty = max(r["suggested_qty"], s.reorder_level * 2)
                if s.product.kind == "tint":
                    qty = D(4)
                by_sup.setdefault(SUPPLIER_FOR[s.product.category.code], []).append(dict(sku=s.id, qty=str(qty), unit_cost=str(s.cost_price)))
            for si, lines in by_sup.items():
                po = purchasing.save_po(dict(supplier=self.suppliers[si].id, lines=lines, location=self.shop.id), manager, when=at(d, 10))
                self.pending_grn.append((po, d + timedelta(days=2)))

    def finishing_touches(self, today):
        manager, stock_u = self.users[Role.MANAGER], self.users[Role.INVENTORY]
        # Quotations in different states
        cust = self.customers
        quotes = [(cust[2], "House # 14, DHA Phase 6 — full interior", 6, "sent"), (cust[1], "Office block, Gulberg — exterior", 4, "accepted"),
                  (None, "Mr. Tariq — 3 rooms", 9, "sent"), (cust[4], "Cafe renovation, MM Alam Road", 40, "expired"), (cust[8], "Apartment repaint", 1, "draft")]
        paints = [s for s in self.skus if s.product.kind in ("paint", "prep") and s.pack_label_en.startswith(("Gallon", "Drum", "Bag"))]
        for c, site, days_ago, status in quotes:
            lines = [dict(sku=s.id, qty=self.rng.choice([2, 4, 6, 8, 10])) for s in self.rng.sample(paints, self.rng.randint(3, 6))]
            when = at(today - timedelta(days=days_ago), 12)
            q = sales.save_quotation(dict(customer=c.id if c else None, customer_name="Mr. Tariq" if not c else "", customer_phone="0333-7654321" if not c else "",
                                          site=site, lines=lines, valid_days=15), manager, when=when)
            Quotation.objects.filter(pk=q.pk).update(status=status)
        # A PO ordered but not yet received, and a receipt not yet billed (shows GRNI)
        for po, due in self.pending_grn:
            PurchaseOrder.objects.filter(pk=po.pk).update(status="ordered" if not po.receipts.exists() else "partial")
        # A ready (unsold) mix waiting for pickup
        self.make_mix(timezone.now() - timedelta(hours=1), stock_u, cust[0])
        ShopSettings.objects.filter(pk=1).update(name_en="RangDesk Paint House", name_ur="رنگ ڈیسک پینٹ ہاؤس", address_en="Shop 12, Main Bazaar, Lahore",
                                                 address_ur="دکان 12، مین بازار، لاہور", phone="042-3500000",
                                                 receipt_footer_en="Tinted or mixed paint is not returnable. Thank you!",
                                                 receipt_footer_ur="مکس / ٹنٹ شدہ پینٹ واپس نہیں ہوگا۔ شکریہ!")
        # leave today's shifts open for the demo cashier
        assert StockLevel.objects.filter(qty__lt=0).count() == 0, "negative stock after seed"
