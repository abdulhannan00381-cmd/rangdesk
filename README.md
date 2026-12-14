# RangDesk · رنگ ڈیسک

Point of sale and back office for a Pakistani retail paint shop, in English and Urdu.
It covers billing, khata (udhaar), quotations, inventory with shop and godown, purchasing, manual tinting, double-entry accounts and reports.

It runs on one PC in the shop (the "server"). Tills, tablets and phones on the shop Wi-Fi open it in a browser.

---

## 1. Install on the shop server (one time)

You need **Docker Desktop** (Windows/macOS) or **Docker Engine** (Linux).

1. Copy this folder to the server PC.
2. Copy `.env.example` to `.env` and open it in Notepad.
   - Change every value marked `CHANGE-ME`. Use long random values for `POSTGRES_PASSWORD` and `DJANGO_SECRET_KEY`.
   - Add the server's network address to `DJANGO_ALLOWED_HOSTS` and `DJANGO_CSRF_TRUSTED_ORIGINS`, for example `192.168.1.10` and `http://192.168.1.10:3000`.
3. Start it:

   ```powershell
   docker compose up -d --build
   ```

4. On any device on the shop network, open `http://<server-ip>:3000` and sign in with `OWNER_USERNAME` / `OWNER_PASSWORD`.
5. In **Settings**, do these in order:
   1. Enter the shop name, address and logo.
   2. Set the tax rate and the receipt paper size.
   3. Create a user for each staff member.

### Trying it with demo data

Set `SEED_DEMO=1` in `.env` **before the first start**. Demo data only loads into an empty database.

It adds:
- 60 products
- 12 customers and 4 suppliers
- about a year of sales, purchases, mixes and expenses
- demo users `manager`, `cashier`, `stock` and `accounts`

The demo users' passwords are `DEMO_PASSWORD`, or random passwords printed once in the log (`docker compose logs backend`).

**Do not use demo data for a real shop.** Start fresh instead: `docker compose down -v` deletes all data.

## 2. Daily use

| Who | Where | What |
|---|---|---|
| Cashier | **Billing** | Opens a shift with the drawer cash, then bills. Search or scan products, choose shade and pack, pick the customer, choose the payment method, and press **F9**. |
| Cashier | **Invoices → Shift & day close** | Counts the drawer at day end. Any difference is booked to Cash over/short. |
| Manager | Approval pop-up | Approves discounts above the cashier limit, returns, and udhaar over a customer's credit limit. |
| Anyone allowed | **Customers · Khata** | Takes khata payments, prints statements, sees ageing and shade history. |
| Stock staff | **Purchases** | Order → receive goods (stock goes up) → enter the supplier bill → pay. |
| Tinting operator | **Tinting** | Posts a mix (base and colorants leave stock once) and prints the tin label. The mix then waits in Billing → *Ready mixes*. |
| Owner / accountant | **Accounts, Reports** | Expenses, bank deposits, owner drawings, P&L, balance sheet, trial balance, ageing, stock valuation. Reports export to PDF, Excel and CSV. |

Keyboard: **F2** search products · **F9** complete sale · **Ctrl K** global search · **Enter** after a scan adds the item.

## 3. Backups

Run `scripts/backup.ps1` (Windows) or `scripts/backup.sh` (Linux) every day. Set it up with Task Scheduler or cron.

The scripts write database dumps to `backups/` and keep the latest 30. **Copy that folder off the server regularly**, for example to a USB drive or another PC. A backup on the same disk does not protect against disk failure or theft.

To restore a backup:

```powershell
Get-Content backups\rangdesk-YYYYMMDD-HHMM.sql | docker compose exec -T db psql -U rangdesk -d rangdesk
```

## 4. How the numbers stay correct

- Every sale, receipt, return, goods receipt, bill, payment, mix, adjustment, expense and shift close posts a **balanced double-entry journal**. Unbalanced entries are rejected.
- Posted documents are never edited:
  - Invoices are corrected with credit notes.
  - Journals are corrected with reversals.
  - Every change is recorded in the audit log.
- **Stock rises only when goods are received**, not when a bill is entered. Each stock change is a recorded movement.
- Stock is valued at **moving weighted-average cost**. The stock valuation report matches the Inventory account to the paisa.
- A tint mix deducts base and colorant **once**. Selling the mix does not deduct stock again, and tinted paint is never restocked on return.
- Khata payments reduce the receivable. They are **not** counted as sales.
- Document numbers are gap-free per year, for example `INV-2026-000123`.
- Retried requests, such as a double-click or a dropped connection, do not create duplicates.
- Roles are enforced on the server. Cashiers cannot see cost prices or change prices.

## 5. What RangDesk does **not** do

- **No payment gateway.** Cash, bank, card, JazzCash and Easypaisa are recorded only; no money is moved.
- **No FBR integration.** Tax uses the rate you enter in Settings and is for internal records only. It is not an FBR filing.
- **No tinting machine connection.** Tinting is manual; the operator enters colorant amounts.
- **No silent printing.** Receipts (80 mm, 58 mm) and A4 invoices print through the browser's print dialog to any installed printer.
- **No offline billing.** Devices need the shop network and the server to be on.
- **Demo data is illustrative.** Demo prices, shade names and most products are made up ("Generic (demo)"). Brand names appear only for publicly listed product families, with no verified prices, shade codes or SKUs. Enter your own catalogue and prices before real use.
- **Screen colours are approximate.** On-screen swatches are not a colour match.

## 6. Development

```powershell
# backend (SQLite, debug)
cd backend
python -m venv ..\.venv-local; ..\.venv-local\Scripts\pip install -r requirements.txt
$env:DATABASE_ENGINE="sqlite"; $env:DJANGO_DEBUG="1"
..\.venv-local\Scripts\python manage.py migrate
..\.venv-local\Scripts\python manage.py seed_demo --days 60
..\.venv-local\Scripts\python manage.py runserver 8000
..\.venv-local\Scripts\python manage.py test erp

# frontend (proxies /api to http://localhost:8000)
cd frontend
npm install
npm run dev
```

PDF generation (WeasyPrint) needs Pango, which the Docker image includes. On a plain Windows install, PDF endpoints fail unless GTK is installed; everything else works.

### Layout

```
backend/   Django + DRF
  erp/models     data model (catalog, sales, purchasing, tinting, ledger)
  erp/services   all business rules (posting, stock, costing, approvals)
  erp/api        HTTP endpoints, exports, PDFs
  erp/tests      business acceptance tests
frontend/  Next.js + TypeScript (app router), bilingual UI, light/dark, responsive
scripts/   backups
```
