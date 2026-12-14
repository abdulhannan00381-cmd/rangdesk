"""Acceptance checks for stock, khata, purchasing, tinting, accounting integrity and permissions."""
import json
from decimal import Decimal as D

from django.test import TestCase

from erp.models import (
    SKU, Brand, Category, Customer, JournalLine, Location, MixJob, Product, Role, Sale, SaleLine, StockLevel, StockMovement, Supplier, User,
)
from erp.services import ledger, purchasing, reports, sales, stock, tinting
from erp.services.common import BusinessError
from erp.services.setup import ensure_base


def make_user(username, role):
    return User.objects.create_user(username=username, password="pw-test-12345", role=role)


class Base(TestCase):
    def setUp(self):
        ensure_base()
        self.shop = Location.objects.get(code="SHOP")
        self.owner = make_user("owner", Role.OWNER)
        self.manager = make_user("manager", Role.MANAGER)
        self.cashier = make_user("cashier", Role.CASHIER)
        self.stocky = make_user("stock", Role.INVENTORY)
        cat = Category.objects.get(code="paints")
        tcat = Category.objects.get(code="thinners")
        brand = Brand.objects.create(name_en="Generic (demo)")
        self.emul = Product.objects.create(name_en="Interior Emulsion", name_ur="ایملشن", category=cat, brand=brand, kind="paint")
        tint = Product.objects.create(name_en="Colorant", category=tcat, brand=brand, kind="tint")
        self.paint = SKU.objects.create(product=self.emul, sku="EM-G", barcode="111", shade_name_en="White", pack_label_en="Gallon", pack_size=D("3.6"),
                                        pack_unit="L", sale_price=D("4250"), cost_price=D("3300"), reorder_level=5)
        self.black = SKU.objects.create(product=tint, sku="TN-BK", barcode="222", shade_name_en="Black", pack_label_en="1 L", pack_size=D("1"),
                                        pack_unit="L", sale_price=D("2600"), cost_price=D("2000"))
        self.supplier = Supplier.objects.create(name="Test Supplier")
        self.akram = Customer.objects.create(name_en="Akram Painter", phone="0300", kind="painter", price_tier="retail", credit_limit=D("10000"))
        from erp.services.accounts import opening_stock
        opening_stock([(self.paint, D(10), D("3300")), (self.black, D(2), D("2000"))], self.shop, self.owner)
        sales.open_shift(self.cashier, self.shop, 5000)
        sales.open_shift(self.manager, self.shop, 5000)

    def qty(self, sku):
        return sum(l.qty for l in StockLevel.objects.filter(sku=sku))

    def assert_books_balance(self):
        tb = ledger.trial_balance()
        self.assertTrue(tb["balanced"], tb)
        val = reports.stock_valuation()
        self.assertEqual(val["total"], val["ledger_inventory"], "stock valuation must equal the Inventory account")
        ar = ledger.account_balances().get(ledger.AR, (D(0), D(0)))
        self.assertEqual(sum(ledger.customer_balance(c) for c in Customer.objects.all()), ar[0] - ar[1], "khata total must equal receivables")
        ap = ledger.account_balances().get(ledger.AP, (D(0), D(0)))
        self.assertEqual(sum(ledger.supplier_balance(s) for s in Supplier.objects.all()), ap[1] - ap[0], "supplier balances must equal payables")


class SaleTests(Base):
    def test_cash_sale_deducts_stock_once_and_balances(self):
        s = sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=2)], payments=[dict(method="cash", amount=10000)]), self.cashier)
        self.assertEqual(self.qty(self.paint), D(8))
        self.assertEqual(s.total, D("8500"))
        self.assertEqual(s.change_given, D("1500"))
        self.assertEqual(s.paid_total, D("8500"))
        self.assertEqual(s.credit_amount, 0)
        self.assertEqual(s.cost_total, D("6600.00"))
        self.assertEqual(StockMovement.objects.filter(ref_type="sale", ref_id=s.id).count(), 1)
        self.assert_books_balance()

    def test_udhaar_needs_named_customer(self):
        with self.assertRaises(BusinessError) as e:
            sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=1000)]), self.cashier)
        self.assertEqual(e.exception.code, "credit_needs_customer")
        self.assertEqual(self.qty(self.paint), D(10), "failed sale must not change stock")

    def test_credit_sale_updates_khata_and_limit_needs_manager(self):
        s = sales.create_sale(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=2)], payments=[dict(method="cash", amount=2000)]), self.cashier)
        self.assertEqual(s.credit_amount, D("6500"))
        self.assertEqual(ledger.customer_balance(self.akram), D("6500"))
        with self.assertRaises(BusinessError) as e:  # 6500 + 4250 > 10000
            sales.create_sale(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=1)]), self.cashier)
        self.assertEqual(e.exception.code, "approval_required")
        s2 = sales.create_sale(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=1)],
                                    approval=dict(username="manager", password="pw-test-12345")), self.cashier)
        self.assertEqual(s2.credit_override_by, self.manager)
        self.assert_books_balance()

    def test_khata_payment_reduces_receivable_not_revenue(self):
        sales.create_sale(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=1)]), self.cashier)
        revenue_before = ledger.profit_and_loss(None, None)["net_revenue"]
        sales.receive_payment(dict(customer=self.akram.id, amount=3000, method="jazzcash"), self.cashier)
        self.assertEqual(ledger.customer_balance(self.akram), D("1250"))
        self.assertEqual(ledger.profit_and_loss(None, None)["net_revenue"], revenue_before)
        self.assert_books_balance()

    def test_negative_stock_blocked(self):
        with self.assertRaises(BusinessError) as e:
            sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=11)], payments=[dict(method="cash", amount=50000)]), self.cashier)
        self.assertEqual(e.exception.code, "insufficient_stock")
        self.assertEqual(Sale.objects.count(), 0)

    def test_idempotent_client_ref(self):
        data = dict(client_ref="till-1-abc", lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=4250)])
        a = sales.create_sale(dict(data), self.cashier)
        b = sales.create_sale(dict(data), self.cashier)
        self.assertEqual(a.pk, b.pk)
        self.assertEqual(self.qty(self.paint), D(9))

    def test_cashier_cannot_override_price_or_big_discount(self):
        with self.assertRaises(BusinessError) as e:
            sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1, unit_price=100)], payments=[dict(method="cash", amount=100)]), self.cashier)
        self.assertEqual(e.exception.code, "price_locked")
        with self.assertRaises(BusinessError) as e:
            sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1, discount=1000)], payments=[dict(method="cash", amount=3250)]), self.cashier)
        self.assertEqual(e.exception.code, "approval_required")
        s = sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1, discount=200)], payments=[dict(method="cash", amount=4050)]), self.cashier)
        self.assertEqual(s.total, D("4050"))

    def test_shift_requires_open_and_close_books_over_short(self):
        other = make_user("c2", Role.CASHIER)
        with self.assertRaises(BusinessError) as e:
            sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=4250)]), other)
        self.assertEqual(e.exception.code, "no_shift")
        sh = sales.open_shift(other, self.shop, 1000)
        sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=4250)]), other)
        self.assertEqual(sales.shift_summary(sh)["expected_cash"], D("5250"))
        cash_before = ledger.account_balances().get(ledger.CASH)
        sales.close_shift(sh, other, D("5150"))
        cash_after = ledger.account_balances().get(ledger.CASH)
        self.assertEqual((cash_after[0] - cash_after[1]) - (cash_before[0] - cash_before[1]), D("-100"))
        self.assert_books_balance()


class ReturnTests(Base):
    def test_return_restocks_and_original_unchanged(self):
        s = sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=2)], payments=[dict(method="cash", amount=8500)]), self.cashier)
        line = s.lines.first()
        with self.assertRaises(BusinessError) as e:
            sales.create_return(s, dict(lines=[dict(sale_line=line.id, qty=1)], refund_method="cash", reason="x"), self.cashier)
        self.assertEqual(e.exception.code, "approval_required")
        r = sales.create_return(s, dict(lines=[dict(sale_line=line.id, qty=1)], refund_method="cash", reason="Unopened"), self.manager)
        self.assertEqual(r.total, D("4250"))
        self.assertEqual(self.qty(self.paint), D(9))
        s.refresh_from_db()
        self.assertEqual(s.total, D("8500"), "posted invoice must not be edited")
        self.assertEqual(s.returned_total, D("4250"))
        with self.assertRaises(BusinessError) as e:
            sales.create_return(s, dict(lines=[dict(sale_line=line.id, qty=2)], refund_method="cash", reason="again"), self.manager)
        self.assertEqual(e.exception.code, "over_return")
        self.assert_books_balance()


class PurchasingTests(Base):
    def test_receipt_adds_stock_bill_only_payable(self):
        po = purchasing.save_po(dict(supplier=self.supplier.id, lines=[dict(sku=self.paint.id, qty=10, unit_cost="3500")]), self.manager)
        line = po.lines.first()
        grn = purchasing.receive_goods(dict(po=po.id, lines=[dict(po_line=line.id, qty=6)]), self.stocky)
        self.assertEqual(self.qty(self.paint), D(16))
        po.refresh_from_db()
        self.assertEqual(po.status, "partial")
        self.paint.refresh_from_db()
        self.assertEqual(self.paint.avg_cost, D("3375.0000"))  # (10*3300 + 6*3500) / 16
        with self.assertRaises(BusinessError):
            purchasing.receive_goods(dict(po=po.id, lines=[dict(po_line=line.id, qty=5)]), self.stocky)
        before = self.qty(self.paint)
        bill = purchasing.create_bill(dict(supplier=self.supplier.id, grns=[grn.id], other_charges=500), self.owner)
        self.assertEqual(self.qty(self.paint), before, "a bill must not change stock")
        self.assertEqual(ledger.supplier_balance(self.supplier), D("21500"))
        with self.assertRaises(BusinessError):
            purchasing.create_bill(dict(supplier=self.supplier.id, grns=[grn.id]), self.owner)
        purchasing.pay_supplier(dict(supplier=self.supplier.id, bill=bill.id, amount="21500", method="bank"), self.owner)
        self.assertEqual(ledger.supplier_balance(self.supplier), 0)
        grni = ledger.account_balances().get(ledger.GRNI)
        self.assertEqual(grni[0] - grni[1], 0)
        self.assert_books_balance()


class TintingTests(Base):
    def test_mix_deducts_once_and_sale_does_not_deduct_again(self):
        recipe = tinting.save_recipe(dict(name_en="Grey", base_product=self.emul.id, lines=[dict(colorant=self.black.id, ml_per_litre="1.5")]), self.stocky)
        v2 = tinting.save_recipe(dict(lines=[dict(colorant=self.black.id, ml_per_litre="1.8")]), self.stocky, previous=recipe)
        self.assertEqual(v2.version, 2)
        recipe.refresh_from_db()
        self.assertFalse(recipe.is_current)
        job = tinting.post_mix(dict(base_sku=self.paint.id, recipe=v2.id, lines=[dict(colorant=self.black.id, ml="6.5")], price="4600"), self.cashier)
        self.assertEqual(self.qty(self.paint), D(9))
        self.assertEqual(self.qty(self.black), D("1.9935"))
        self.assertEqual(job.cost_total, D("3313.00"))
        s = sales.create_sale(dict(lines=[dict(mix_job=job.id)], payments=[dict(method="cash", amount=4600)]), self.cashier)
        self.assertEqual(self.qty(self.paint), D(9), "selling the mix must not deduct base again")
        self.assertEqual(s.cost_total, D("3313.00"))
        job.refresh_from_db()
        self.assertEqual(job.status, "sold")
        with self.assertRaises(BusinessError):
            sales.create_sale(dict(lines=[dict(mix_job=job.id)], payments=[dict(method="cash", amount=4600)]), self.cashier)
        mixed = ledger.account_balances().get(ledger.MIXED)
        self.assertEqual(mixed[0] - mixed[1], 0)
        line = SaleLine.objects.get(mix_job=job)
        r = sales.create_return(s, dict(lines=[dict(sale_line=line.id, qty=1)], refund_method="cash", reason="wrong shade"), self.manager)
        self.assertEqual(self.qty(self.paint), D(9), "tinted paint is never restocked")
        self.assertFalse(r.lines.first().restock)
        self.assert_books_balance()


class StockTests(Base):
    def test_damage_transfer_and_count(self):
        godown = Location.objects.get(code="GODOWN")
        stock.adjust(self.paint, self.shop, D(-1), "damage", "Leaking", self.stocky)
        stock.transfer(self.shop, godown, [(self.paint, D(3))], self.stocky)
        self.assertEqual(stock.on_hand(self.paint, godown), D(3))
        self.assertEqual(self.qty(self.paint), D(9))
        c = stock.create_count(self.shop, [(self.paint, D(5))], self.stocky)
        stock.post_count(c, self.stocky)
        self.assertEqual(stock.on_hand(self.paint, self.shop), D(5))
        with self.assertRaises(BusinessError):
            stock.adjust(self.paint, self.shop, D(-1), "damage", "", self.stocky)
        self.assert_books_balance()


class ApiPermissionTests(Base):
    def login(self, username):
        self.client.post("/api/auth/login", json.dumps(dict(username=username, password="pw-test-12345")), content_type="application/json")

    def test_cashier_sees_no_cost_and_cannot_adjust(self):
        self.login("cashier")
        rows = self.client.get("/api/skus").json()
        self.assertNotIn("avg_cost", rows[0])
        r = self.client.post("/api/stock/adjust", json.dumps(dict(sku=self.paint.id, qty=-1, kind="damage", reason="x")), content_type="application/json")
        self.assertEqual(r.status_code, 403)
        r = self.client.patch("/api/settings", json.dumps(dict(tax_rate=5)), content_type="application/json")
        self.assertEqual(r.status_code, 403)
        self.assertEqual(self.client.get("/api/reports/pnl").status_code, 403)

    def test_unauthenticated_blocked(self):
        self.assertIn(self.client.get("/api/skus").status_code, (401, 403))

    def test_owner_sees_cost_and_sale_via_api(self):
        self.login("owner")
        self.assertIn("avg_cost", self.client.get("/api/skus").json()[0])
        self.client.post("/api/shifts/open", json.dumps(dict(opening_float=0)), content_type="application/json")
        r = self.client.post("/api/sales", json.dumps(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="card", amount=4250)])),
                             content_type="application/json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertTrue(r.json()["number"].startswith("INV-"))
        self.assertEqual(self.client.get("/api/dashboard").status_code, 200)

    def test_numbers_are_sequential(self):
        a = sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=4250)]), self.cashier)
        b = sales.create_sale(dict(lines=[dict(sku=self.paint.id, qty=1)], payments=[dict(method="cash", amount=4250)]), self.cashier)
        self.assertEqual(int(b.number.split("-")[-1]), int(a.number.split("-")[-1]) + 1)


class QuotationTests(Base):
    def test_convert_quote_creates_sale_and_locks(self):
        q = sales.save_quotation(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=2)]), self.cashier)
        s = sales.convert_quotation(q, dict(payments=[dict(method="cash", amount=8500)]), self.cashier)
        q.refresh_from_db()
        self.assertEqual(q.status, "converted")
        self.assertEqual(s.quotation_id, q.id)
        with self.assertRaises(BusinessError):
            sales.convert_quotation(q, {}, self.cashier)
        with self.assertRaises(BusinessError):
            sales.save_quotation(dict(customer=self.akram.id, lines=[dict(sku=self.paint.id, qty=1)]), self.cashier, quotation=q)


class LedgerTests(Base):
    def test_unbalanced_journal_rejected_and_reversal(self):
        with self.assertRaises(BusinessError):
            ledger.post("bad", [dict(account=ledger.CASH, debit=D(10)), dict(account=ledger.SALES, credit=D(9))])
        e = ledger.post("ok", [dict(account="6090", debit=D(10)), dict(account=ledger.CASH, credit=D(10))], source={"type": "manual"})
        ledger.reverse(e, self.owner)
        with self.assertRaises(BusinessError):
            ledger.reverse(e, self.owner)
        self.assertEqual(JournalLine.objects.filter(account__code="6090").count(), 2)
        self.assert_books_balance()

    def test_mixjob_model_exists(self):
        self.assertEqual(MixJob.objects.count(), 0)
