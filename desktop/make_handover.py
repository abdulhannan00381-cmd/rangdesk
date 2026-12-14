"""Create the handover zip:  .venv-local\\Scripts\\python desktop\\make_handover.py  (run build.py first)."""
import datetime as dt
import fnmatch
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
APP = HERE / "dist" / "RangDesk"
OUT = PROJECT / "handover" / f"RangDesk-Handover-{dt.date.today():%Y-%m-%d}.zip"

# Never ship secrets, local databases, caches or build output in the source folder.
EXCLUDE_DIRS = {".git", ".claude", ".venv-local", "node_modules", ".next", "__pycache__", "media", "staticfiles",
                "build", "dist", "handover", "backups", "bridge"}
EXCLUDE_FILES = [".env", ".local-dev.env", ".smoke.py", "*.sqlite3", "db.sqlite3", "*.log", "*.pyc", "*.spec", "rangdesk.ico"]


def source_files():
    for p in sorted(PROJECT.rglob("*")):
        rel = p.relative_to(PROJECT)
        if any(part in EXCLUDE_DIRS for part in rel.parts) or not p.is_file():
            continue
        if any(fnmatch.fnmatch(p.name, pat) for pat in EXCLUDE_FILES):
            continue
        yield p, rel


def main():
    assert (APP / "RangDesk.exe").exists(), "Run desktop/build.py first"
    assert not (APP / "data").exists(), "dist/RangDesk/data exists - it may hold real data; remove it before packing"
    OUT.parent.mkdir(exist_ok=True)
    n = 0
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        z.write(HERE / "HANDOVER.html", "HANDOVER.html")
        for p in sorted(APP.rglob("*")):
            if p.is_file():
                z.write(p, Path("1-RangDesk-Windows/RangDesk") / p.relative_to(APP)); n += 1
        for p, rel in source_files():
            z.write(p, Path("2-Source-Code") / rel); n += 1
    print(f"{OUT}  ({n} files, {OUT.stat().st_size / 1e6:.0f} MB)")


if __name__ == "__main__":
    main()
