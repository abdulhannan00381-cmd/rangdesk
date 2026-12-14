RangDesk  |  رنگ ڈیسک  -  Paint shop POS & ERP (Windows)
=====================================================

START
  1. Copy this whole "RangDesk" folder to the shop PC, e.g. C:\RangDesk
     (not inside "Program Files"; the app saves its data in this folder).
  2. Double-click RangDesk.exe
     - The first time, Windows may show "Windows protected your PC".
       Click "More info" > "Run anyway". (The program is not code-signed.)
     - The first time, Windows Firewall may ask about network access.
       Allow "Private networks" if other tills/phones should connect.
  3. First start only: a black window asks you to create the OWNER username and
     password, and whether to load DEMO data. Type DEMO only for a trial;
     press Enter for a real, empty shop.
  4. Your browser opens RangDesk. Sign in with the owner account.

DAILY USE
  - Keep the black "RangDesk - shop server" window open while the shop is working.
    Closing it stops RangDesk.
  - Other tills, tablets or phones on the same Wi-Fi: open the address shown in
    the black window, e.g. http://192.168.1.10:3765
  - Starting RangDesk.exe again while it runs just opens the browser.

YOUR DATA  (back this up!)
  - Everything is in the "data" folder:
      data\rangdesk.sqlite3   the database (sales, khata, stock, accounts)
      data\backups\           an automatic copy every day RangDesk starts (last 30 kept)
      data\media\             your logo
      data\secret.key         keep it with the database
  - Copy the "data" folder to a USB drive or another PC regularly. A backup on the
    same PC does not protect against a dead disk or theft.
  - To restore: close RangDesk, replace data\rangdesk.sqlite3 with a backup copy
    (rename it to rangdesk.sqlite3), start RangDesk.
  - Moving to a new PC: copy the whole RangDesk folder including "data".

PRINTING
  - Receipts (80 mm / 58 mm) and A4 invoices, quotations, statements and reports
    open a print-ready page and the browser's print dialog. Choose your printer, or
    "Save as PDF" / "Microsoft Print to PDF" to get a PDF file.
  - There is no silent (no-dialog) printing.

WHAT IT DOES NOT DO
  - No payment gateway: cash, bank, card, JazzCash, Easypaisa are recorded only.
  - No FBR integration: tax uses the rate you set, for internal records only.
  - No tinting-machine connection: tinting is entered by hand.
  - Demo prices, products and shades are made up. Enter your own before real use.
  - On-screen colour swatches are approximate.
  - Needs this PC switched on with RangDesk running; tills cannot sell without it.

PROBLEMS
  - "Port 8765 is used by another program": another program is using that port;
    close it or restart the PC.
  - The app does not open: look at data\web.log
  - Use a different web port: set environment variable RANGDESK_PORT (default 3765).
