"""Build the Windows desktop version:  .venv-local\\Scripts\\python desktop\\build.py

Produces desktop/dist/RangDesk/ (RangDesk.exe + web + node). Needs: Node.js installed, and the
backend requirements + pyinstaller + waitress in the Python environment that runs this script.
"""
import os
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
FRONTEND = PROJECT / "frontend"
BACKEND = PROJECT / "backend"
DIST = HERE / "dist" / "RangDesk"
BUILD = HERE / "build"


def run(cmd, **kw):
    print(">", " ".join(map(str, cmd)), flush=True)
    subprocess.run(cmd, check=True, **kw)


def make_icon():
    from PIL import Image, ImageDraw
    ico = HERE / "rangdesk.ico"
    size = 256
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, size - 1, size - 1), radius=56, fill=(16, 33, 29, 255))
    colours = [(31, 179, 148), (201, 138, 38), (194, 83, 46), (240, 232, 214)]
    pad, gap = 44, 16
    cell = (size - 2 * pad - gap) // 2
    for i, c in enumerate(colours):
        x = pad + (i % 2) * (cell + gap)
        y = pad + (i // 2) * (cell + gap)
        d.rounded_rectangle((x, y, x + cell, y + cell), radius=22, fill=c + (255,))
    img.save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
    return ico


def build_frontend():
    npm = shutil.which("npm") or shutil.which("npm.cmd")
    env = dict(os.environ, BACKEND_URL="http://127.0.0.1:8765", NEXT_TELEMETRY_DISABLED="1")
    run([npm, "run", "build"], cwd=FRONTEND, env=env, shell=False)


def app_modules():
    """Every backend module, listed explicitly: Django loads apps, migrations and commands by name."""
    mods = []
    for pkg in ("erp", "rangdesk"):
        for f in (BACKEND / pkg).rglob("*.py"):
            rel = f.relative_to(BACKEND).with_suffix("")
            parts = list(rel.parts)
            if parts[-1] == "__init__":
                parts = parts[:-1]
            if "tests" in parts:
                continue
            mods.append(".".join(parts))
    return sorted(set(mods))


def build_exe(icon):
    hidden = [arg for m in app_modules() for arg in ("--hidden-import", m)]
    run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--console", "--name", "RangDesk",
         "--icon", str(icon), "--distpath", str(HERE / "dist"), "--workpath", str(BUILD), "--specpath", str(BUILD),
         "--paths", str(BACKEND), *hidden,
         "--add-data", f"{BACKEND / 'erp' / 'templates'}{os.pathsep}erp/templates",
         "--collect-all", "django", "--collect-all", "rest_framework", "--collect-all", "openpyxl",
         "--collect-submodules", "waitress",
         "--exclude-module", "weasyprint", "--exclude-module", "psycopg", "--exclude-module", "tkinter",
         str(HERE / "launcher.py")])


def assemble():
    web = DIST / "web"
    if web.exists():
        shutil.rmtree(web)
    shutil.copytree(FRONTEND / ".next" / "standalone", web)
    shutil.copytree(FRONTEND / ".next" / "static", web / ".next" / "static")
    shutil.copytree(FRONTEND / "public", web / "public", dirs_exist_ok=True)
    node_dir = DIST / "node"
    node_dir.mkdir(exist_ok=True)
    shutil.copy2(shutil.which("node"), node_dir / "node.exe")
    shutil.copy2(HERE / "README-FIRST.txt", DIST / "README-FIRST.txt")


if __name__ == "__main__":
    icon = make_icon()
    build_frontend()
    build_exe(icon)
    assemble()
    print(f"\nDone: {DIST}")
