import csv
import io
import json
from datetime import date, datetime
from decimal import Decimal

from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import exception_handler as drf_handler

from ..services.common import BusinessError, can


class Pagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = "page_size"
    max_page_size = 500


def exception_handler(exc, context):
    if isinstance(exc, BusinessError):
        return Response({"detail": exc.message, "code": exc.code, **exc.extra}, status=exc.status)
    if isinstance(exc, ObjectDoesNotExist):
        return Response({"detail": "Not found.", "code": "not_found"}, status=404)
    if isinstance(exc, ValueError):
        return Response({"detail": "Invalid input.", "code": "invalid"}, status=400)
    if isinstance(exc, IntegrityError):
        return Response({"detail": "This conflicts with an existing record (duplicate code or number).", "code": "conflict"}, status=409)
    return drf_handler(exc, context)


def Perm(name):
    class _P(BasePermission):
        def has_permission(self, request, view):
            return can(request.user, name)

    _P.__name__ = f"Perm_{name}"
    return _P


def paginate(request, qs, fn):
    p = Pagination()
    page = p.paginate_queryset(qs, request)
    return p.get_paginated_response([fn(o) for o in page])


def body(request):
    return request.data if isinstance(request.data, dict) else {}


def parse_date(v, default=None):
    if not v:
        return default
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        raise BusinessError(f"Bad date: {v}", "bad_date")


def created(data):
    return Response(data, status=status.HTTP_201_CREATED)


def _cell(v):
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, datetime):
        return timezone.localtime(v).strftime("%Y-%m-%d %H:%M")
    if isinstance(v, date):
        return v.isoformat()
    return v


def export(request, filename, columns, rows, *, title="", subtitle="", totals=None):
    """columns: [(key, header)]. ?format=csv|xlsx|pdf returns a file; otherwise None."""
    fmt = request.query_params.get("export")
    if fmt not in ("csv", "xlsx", "pdf"):
        return None
    if fmt == "csv":
        buf = io.StringIO()
        buf.write("﻿")  # Excel opens UTF-8 Urdu correctly with a BOM
        w = csv.writer(buf)
        w.writerow([h for _, h in columns])
        for r in rows:
            w.writerow([_cell(r.get(k)) for k, _ in columns])
        if totals:
            w.writerow([_cell(totals.get(k, "")) for k, _ in columns])
        resp = HttpResponse(buf.getvalue(), content_type="text/csv; charset=utf-8")
    elif fmt == "xlsx":
        from openpyxl import Workbook
        from openpyxl.styles import Font
        wb = Workbook()
        ws = wb.active
        ws.title = (title or filename)[:31]
        if title:
            ws.append([title])
            ws["A1"].font = Font(bold=True, size=13)
            if subtitle:
                ws.append([subtitle])
            ws.append([])
        ws.append([h for _, h in columns])
        for c in ws[ws.max_row]:
            c.font = Font(bold=True)
        for r in rows:
            ws.append([_cell(r.get(k)) for k, _ in columns])
        if totals:
            ws.append([_cell(totals.get(k, "")) for k, _ in columns])
            for c in ws[ws.max_row]:
                c.font = Font(bold=True)
        for col in ws.columns:
            ws.column_dimensions[col[0].column_letter].width = min(48, max(10, *(len(str(c.value or "")) + 2 for c in col)))
        out = io.BytesIO()
        wb.save(out)
        resp = HttpResponse(out.getvalue(), content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    else:
        from .pdf import document_response
        return document_response("pdf/table.html", dict(title=title or filename, subtitle=subtitle, columns=columns,
                                                         rows=[[_fmt(r.get(k)) for k, _ in columns] for r in rows],
                                                         totals=[_fmt(totals.get(k, "")) for k, _ in columns] if totals else None),
                                 filename, attachment=True)
    resp["Content-Disposition"] = f'attachment; filename="{filename}.{fmt}"'
    return resp


def _fmt(v):
    v = _cell(v)
    if isinstance(v, float):
        return f"{v:,.2f}".rstrip("0").rstrip(".") if v % 1 else f"{v:,.0f}"
    return "" if v is None else str(v)


def jsonable(o):
    return json.loads(json.dumps(o, default=lambda x: float(x) if isinstance(x, Decimal) else str(x)))
