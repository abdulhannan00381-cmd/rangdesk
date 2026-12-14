"""RangDesk for Windows: one double-click starts the shop server and opens the app in the browser.

Folder layout next to RangDesk.exe:
    web/       Next.js frontend (standalone build)
    node/      node.exe that runs it
    data/      created on first start: database, logo, backups, secret key  <- the shop's data
The backend (Django) is frozen inside RangDesk.exe. It listens on 127.0.0.1 only; tills on the
shop network reach the app through the web server, which forwards /api to it.
"""
import ctypes
import datetime as dt
import getpass
import os
import secrets
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

WEB_PORT = int(os.environ.get("RANGDESK_PORT", "3765"))
API_PORT = 8765  # fixed: the web server was built to forward /api to this port
KEEP_BACKUPS = 30

ROOT = Path(sys.executable).resolve().parent if getattr(sys, "frozen", False) else Path(__file__).resolve().parent / "dist" / "RangDesk"
DATA = ROOT / "data"
WEB = ROOT / "web"
NODE = ROOT / "node" / "node.exe"


def say(msg=""):
    print(msg, flush=True)


def port_open(port):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def lan_ips():
    try:
        ips = socket.gethostbyname_ex(socket.gethostname())[2]
    except OSError:
        ips = []
    return [ip for ip in ips if not ip.startswith("127.") and not ip.startswith("169.254.")]


def configure_env():
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / "media").mkdir(exist_ok=True)
    key_file = DATA / "secret.key"
    if not key_file.exists():
        key_file.write_text(secrets.token_urlsafe(50), encoding="ascii")
    origins = [f"http://localhost:{WEB_PORT}", f"http://127.0.0.1:{WEB_PORT}"] + [f"http://{ip}:{WEB_PORT}" for ip in lan_ips()]
    os.environ.update(
        DJANGO_SETTINGS_MODULE="rangdesk.settings",
        DATABASE_ENGINE="sqlite",
        SQLITE_PATH=str(DATA / "rangdesk.sqlite3"),
        MEDIA_ROOT=str(DATA / "media"),
        DJANGO_SECRET_KEY=key_file.read_text(encoding="ascii").strip(),
        DJANGO_DEBUG="0",
        DJANGO_ALLOWED_HOSTS="127.0.0.1,localhost",
        DJANGO_CSRF_TRUSTED_ORIGINS=",".join(origins),
        LOG_LEVEL="ERROR",
    )


def backup_database():
    db = DATA / "rangdesk.sqlite3"
    if not db.exists():
        return
    folder = DATA / "backups"
    folder.mkdir(exist_ok=True)
    target = folder / f"rangdesk-{dt.date.today():%Y-%m-%d}.sqlite3"
    if target.exists():
        return
    src, dst = sqlite3.connect(db), sqlite3.connect(target)
    with dst:
        src.backup(dst)  # consistent copy even while the app is in use
    src.close(); dst.close()
    for old in sorted(folder.glob("rangdesk-*.sqlite3"))[:-KEEP_BACKUPS]:
        old.unlink()
    say(f"  Backup saved: data\\backups\\{target.name}")


def ask_password():
    while True:
        p1 = getpass.getpass("  Choose a password (at least 8 characters, typing is hidden): ")
        if len(p1) < 8:
            say("  Too short, try again."); continue
        if getpass.getpass("  Type it again: ") != p1:
            say("  The two passwords do not match, try again."); continue
        return p1


def first_run_setup():
    from django.core.management import call_command
    from erp.models import User

    call_command("migrate", verbosity=0, interactive=False)
    if User.objects.exists():
        call_command("setup_shop", verbosity=0)
        return
    say("=" * 64)
    say("  FIRST START - create the owner account")
    say("=" * 64)
    unattended = os.environ.get("RANGDESK_OWNER_USERNAME") and os.environ.get("RANGDESK_OWNER_PASSWORD")
    if unattended:  # for IT setup / automated testing
        username, password = os.environ["RANGDESK_OWNER_USERNAME"], os.environ["RANGDESK_OWNER_PASSWORD"]
        name = os.environ.get("RANGDESK_OWNER_NAME", "Owner")
    else:
        username = input("  Owner username [owner]: ").strip() or "owner"
        password = ask_password()
        name = input("  Owner's name (shown on screen) [Owner]: ").strip() or "Owner"
    os.environ.update(OWNER_USERNAME=username, OWNER_PASSWORD=password, OWNER_NAME=name)
    call_command("setup_shop", verbosity=0)
    say(f"  Owner account '{username}' created.")
    say("")
    say("  Load DEMO data to try the software? (60 sample products, customers and")
    say("  about 3 months of sample sales). Do NOT load it for real shop use.")
    choice = os.environ.get("RANGDESK_DEMO", "") if unattended else input("  Type DEMO to load it, or press Enter to start empty: ")
    if choice.strip().upper() in ("DEMO", "1"):
        os.environ["DEMO_PASSWORD"] = password
        say("  Loading demo data, this takes a few minutes...")
        call_command("seed_demo", force=True, days=90)
        say(f"  Demo users manager, cashier, stock, accounts use the same password as '{username}'.")
    say("")


def start_backend():
    from waitress import serve
    from rangdesk.wsgi import application

    t = threading.Thread(target=serve, args=(application,),
                         kwargs=dict(host="127.0.0.1", port=API_PORT, threads=8, ident="RangDesk", _quiet=True), daemon=True)
    t.start()
    return t


def kill_with_us(proc):
    """Put the web server in a Windows job object so it closes when this window closes."""
    k32 = ctypes.windll.kernel32
    job = k32.CreateJobObjectW(None, None)

    class LIMIT(ctypes.Structure):
        _fields_ = [("a", ctypes.c_int64), ("b", ctypes.c_int64), ("LimitFlags", ctypes.c_uint32), ("c", ctypes.c_size_t),
                    ("d", ctypes.c_size_t), ("e", ctypes.c_uint32), ("f", ctypes.c_size_t), ("g", ctypes.c_uint32), ("h", ctypes.c_uint32)]

    class EXT(ctypes.Structure):
        _fields_ = [("basic", LIMIT), ("io", ctypes.c_uint64 * 6), ("p1", ctypes.c_size_t), ("p2", ctypes.c_size_t),
                    ("p3", ctypes.c_size_t), ("p4", ctypes.c_size_t)]

    info = EXT()
    info.basic.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    k32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info))
    k32.AssignProcessToJobObject(job, int(proc._handle))
    return job


def start_web():
    env = dict(os.environ, PORT=str(WEB_PORT), HOSTNAME="0.0.0.0", NODE_ENV="production", NEXT_TELEMETRY_DISABLED="1")
    log = open(DATA / "web.log", "a", encoding="utf-8")
    proc = subprocess.Popen([str(NODE), "server.js"], cwd=WEB, env=env, stdout=log, stderr=subprocess.STDOUT,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    job = kill_with_us(proc)
    return proc, job


def wait_ready(url, seconds=60):
    end = time.time() + seconds
    while time.time() < end:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status < 500:
                    return True
        except Exception:
            time.sleep(0.5)
    return False


def main():
    os.system("title RangDesk - shop server")
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    url = f"http://localhost:{WEB_PORT}"
    say("")
    say("  RangDesk  |  Paint shop POS & ERP")
    say("")
    if port_open(WEB_PORT):
        say("  RangDesk is already running. Opening it in your browser...")
        webbrowser.open(url)
        time.sleep(2)
        return
    if port_open(API_PORT):
        say(f"  Port {API_PORT} is used by another program. Close it and start RangDesk again.")
        input("  Press Enter to close.")
        return
    if not NODE.exists() or not (WEB / "server.js").exists():
        say("  The 'web' or 'node' folder is missing next to RangDesk.exe. Copy the whole RangDesk folder again.")
        input("  Press Enter to close.")
        return

    configure_env()
    sys.path.insert(0, str(ROOT))
    import django
    django.setup()

    say("  Preparing the database...")
    backup_database()
    first_run_setup()

    start_backend()
    proc, _job = start_web()
    if not wait_ready(f"http://127.0.0.1:{WEB_PORT}/login"):
        say("  The app did not start. Details are in data\\web.log")
        input("  Press Enter to close.")
        return

    say("=" * 64)
    say("  RangDesk is running.")
    say(f"  On this PC:            {url}")
    for ip in lan_ips():
        say(f"  Other tills / phones:  http://{ip}:{WEB_PORT}   (same Wi-Fi / network)")
    say("")
    say("  Keep this window open while the shop is working.")
    say("  Close this window to stop RangDesk.")
    say("=" * 64)
    webbrowser.open(url)
    try:
        while proc.poll() is None:
            time.sleep(1)
        say("  The web server stopped unexpectedly. Details are in data\\web.log")
        input("  Press Enter to close.")
    except KeyboardInterrupt:
        pass
    finally:
        if proc.poll() is None:
            proc.terminate()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # show the problem instead of a window that vanishes
        import traceback
        traceback.print_exc()
        say(f"\n  RangDesk could not start: {exc}")
        input("  Press Enter to close.")
