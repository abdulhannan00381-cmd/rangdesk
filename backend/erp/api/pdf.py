"""A4 documents (invoices, quotations, statements, report exports).

With WeasyPrint available (Docker / Linux: Pango + HarfBuzz + Noto fonts) the server returns a real PDF.
Where it is not available (the Windows desktop build), the same A4 layout is returned as a print-ready
page that opens the browser's print dialog, so the user can print it or choose "Save as PDF".
Fonts for that page are served by the frontend from /fonts, so Urdu renders without installed fonts.
"""
from functools import lru_cache

from django.http import HttpResponse
from django.template.loader import render_to_string

from ..models import ShopSettings


@lru_cache(maxsize=1)
def pdf_engine():
    try:
        from weasyprint import HTML  # noqa: F401  (needs native Pango libraries)
        return HTML
    except (ImportError, OSError):
        return None


PRINT_HEAD = """
<style>
@font-face{font-family:"RD Nastaliq";src:url(/fonts/nastaliq-400.woff2) format("woff2");font-weight:400}
@font-face{font-family:"RD Nastaliq";src:url(/fonts/nastaliq-700.woff2) format("woff2");font-weight:700}
@font-face{font-family:"RD Latin";src:url(/fonts/jakarta.woff2) format("woff2");font-weight:200 800}
body,.num{font-family:"RD Latin","Segoe UI",Arial,sans-serif!important}
.ur,[lang=ur],html[dir=rtl] body{font-family:"RD Nastaliq","Noto Nastaliq Urdu","Segoe UI",serif!important}
html{background:#e9e5dd}
body{background:#fff;width:184mm;min-width:184mm;margin:12px auto!important;padding:14mm 13mm;box-shadow:0 2px 14px rgba(0,0,0,.12)}
.rd-bar{position:sticky;top:0;display:flex;gap:8px;justify-content:center;padding:10px;background:#10211D;font:600 14px "RD Latin",Arial,sans-serif}
.rd-bar button{border:0;border-radius:8px;padding:8px 16px;font:inherit;cursor:pointer;background:#fff;color:#10211D}
.rd-bar button.p{background:#1FB394;color:#fff}
@media print{html{background:#fff}body{box-shadow:none;margin:0!important;padding:0;width:auto;min-width:0}.rd-bar{display:none}}
</style>
"""
PRINT_BAR = """
<div class="rd-bar"><button class="p" onclick="print()">Print / Save as PDF</button><button onclick="close()">Close</button></div>
<script>addEventListener("load",function(){document.fonts.ready.then(function(){setTimeout(print,300)})})</script>
"""


def render_document(template, context):
    """Returns (body, content_type, extension)."""
    ctx = dict(shop=ShopSettings.get(), **context)
    html = render_to_string(template, ctx)
    engine = pdf_engine()
    if engine:
        return engine(string=html, base_url="/").write_pdf(), "application/pdf", "pdf"
    html = html.replace("</head>", PRINT_HEAD + "</head>", 1)
    html = html.replace("<body>", "<body>" + PRINT_BAR, 1) if "<body>" in html else PRINT_BAR + html
    return html.encode("utf-8"), "text/html; charset=utf-8", "html"


def document_response(template, context, filename, attachment=False):
    body, ctype, ext = render_document(template, context)
    resp = HttpResponse(body, content_type=ctype)
    if ext == "pdf":
        resp["Content-Disposition"] = f'{"attachment" if attachment else "inline"}; filename="{filename}.pdf"'
    return resp
