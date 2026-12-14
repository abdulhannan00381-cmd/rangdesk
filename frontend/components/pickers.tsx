"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApi, useApp } from "@/lib/app";
import { rs, qty as fq } from "@/lib/fmt";
import { Icon } from "./Icon";

export type SkuRow = any;

/** Cached product list shared by forms (fetched once per mount). */
export function useSkus(extra = "") {
  return useApi<SkuRow[]>(`skus${extra}`);
}

export function skuLabel(s: SkuRow, ur: boolean) {
  return [ur ? s.name_ur : s.name_en, ur ? s.shade_ur || s.shade_en : s.shade_en, ur ? s.pack_ur || s.pack_en : s.pack_en].filter(Boolean).join(" · ");
}

/** Type-ahead SKU search; calls onPick with the chosen SKU. */
export function SkuSearch({ skus, onPick, filter, placeholder, autoFocus, showCost }: {
  skus: SkuRow[]; onPick: (s: SkuRow) => void; filter?: (s: SkuRow) => boolean; placeholder?: string; autoFocus?: boolean; showCost?: boolean;
}) {
  const { tr, lang } = useApp();
  const ur = lang === "ur";
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const t = q.trim().toLowerCase();
  const rows = useMemo(() => {
    const base = filter ? skus.filter(filter) : skus;
    if (!t) return base.slice(0, 30);
    return base.filter((s) => [s.sku, s.barcode, s.name_en, s.name_ur, s.shade_en, s.shade_ur, s.pack_en, s.brand].join(" ").toLowerCase().includes(t)).slice(0, 30);
  }, [skus, t, filter]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const pick = (s: SkuRow) => { onPick(s); setQ(""); setOpen(false); setHi(0); };
  return (
    <div ref={box} style={{ position: "relative" }}>
      <label className="search" style={{ maxWidth: "none", background: "var(--sf)" }}>
        <Icon name="search" style={{ color: "var(--mu)" }} />
        <span className="sr">{placeholder || tr("Add product", "پروڈکٹ شامل کریں")}</span>
        <input value={q} autoFocus={autoFocus} placeholder={placeholder || tr("Search product, SKU or barcode to add…", "پروڈکٹ، SKU یا بارکوڈ تلاش کریں…")}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { setHi((h) => Math.min(rows.length - 1, h + 1)); e.preventDefault(); }
            if (e.key === "ArrowUp") { setHi((h) => Math.max(0, h - 1)); e.preventDefault(); }
            if (e.key === "Enter" && rows[hi]) { e.preventDefault(); pick(rows[hi]); }
            if (e.key === "Escape") setOpen(false);
          }} />
      </label>
      {open && rows.length > 0 && (
        <div className="gsearch" role="listbox">
          {rows.map((s, i) => (
            <button key={s.id} type="button" className="list-item" role="option" aria-selected={i === hi} data-active={i === hi}
              style={i === hi ? { background: "var(--sf2)" } : undefined} onMouseEnter={() => setHi(i)} onClick={() => pick(s)}>
              <span className="sw" style={{ width: 22, height: 22, borderRadius: 7, background: s.swatch || "var(--sf3)" }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontWeight: 700, fontSize: 13.5 }}>{skuLabel(s, ur)}</span>
                <span className="num faint" style={{ fontSize: 11.5 }}>{s.sku}{s.on_hand !== undefined ? ` · ${fq(s.on_hand)} ${tr("on hand", "موجود")}` : ""}</span>
              </span>
              <span className="num" style={{ fontWeight: 700 }}>{rs(showCost && s.avg_cost !== undefined ? s.avg_cost : s.price)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Field({ label, children, hint, style }: { label: string; children: React.ReactNode; hint?: string; style?: React.CSSProperties }) {
  return (
    <label className="field" style={style}>
      {label}
      {children}
      {hint && <span className="faint" style={{ fontSize: 11.5, fontWeight: 500 }}>{hint}</span>}
    </label>
  );
}

export function MoneyInput({ value, onChange, autoFocus, ariaLabel }: { value: string; onChange: (v: string) => void; autoFocus?: boolean; ariaLabel?: string }) {
  return <input className="input num" inputMode="decimal" autoFocus={autoFocus} aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} />;
}

export function MethodSelect({ value, onChange, withKhata }: { value: string; onChange: (v: string) => void; withKhata?: boolean }) {
  const { tr } = useApp();
  return (
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="cash">{tr("Cash", "نقد")}</option>
      <option value="bank">{tr("Bank transfer", "بینک")}</option>
      <option value="card">{tr("Card", "کارڈ")}</option>
      <option value="jazzcash">JazzCash</option>
      <option value="easypaisa">Easypaisa</option>
      {withKhata && <option value="khata">{tr("Credit to khata", "کھاتہ میں جمع")}</option>}
    </select>
  );
}

export function Pager({ page, count, size = 50, onPage }: { page: number; count: number; size?: number; onPage: (p: number) => void }) {
  const { tr } = useApp();
  const pages = Math.max(1, Math.ceil(count / size));
  if (pages <= 1) return null;
  return (
    <div className="row" style={{ justifyContent: "flex-end", padding: "12px 16px", gap: 8 }}>
      <span className="muted num" style={{ fontSize: 12.5 }}>{tr("Page", "صفحہ")} {page} / {pages} · {count}</span>
      <button className="btn sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>{tr("Previous", "پچھلا")}</button>
      <button className="btn sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>{tr("Next", "اگلا")}</button>
    </div>
  );
}

export function DateRange({ from, to, onChange }: { from: string; to: string; onChange: (f: string, t: string) => void }) {
  const { tr } = useApp();
  return (
    <div className="row" style={{ gap: 6 }}>
      <input type="date" className="input num" style={{ height: 40, width: 150 }} value={from} aria-label={tr("From", "سے")} onChange={(e) => onChange(e.target.value, to)} />
      <span className="faint">–</span>
      <input type="date" className="input num" style={{ height: 40, width: 150 }} value={to} aria-label={tr("To", "تک")} onChange={(e) => onChange(from, e.target.value)} />
    </div>
  );
}

export function ExportMenu({ path, label }: { path: string; label?: string }) {
  const { tr } = useApp();
  const [open, setOpen] = useState(false);
  const sep = path.includes("?") ? "&" : "?";
  const go = (f: string) => { window.open(`/api/${path}${sep}export=${f}`, "_blank", "noopener"); setOpen(false); };
  return (
    <div style={{ position: "relative" }}>
      <button className="btn" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}><Icon name="download" size={16} />{label || tr("Export", "ایکسپورٹ")}</button>
      {open && (
        <div className="menu" role="menu" onMouseLeave={() => setOpen(false)}>
          <button role="menuitem" onClick={() => go("pdf")}><Icon name="file" />PDF</button>
          <button role="menuitem" onClick={() => go("xlsx")}><Icon name="reports" />Excel (.xlsx)</button>
          <button role="menuitem" onClick={() => go("csv")}><Icon name="file" />CSV</button>
        </div>
      )}
    </div>
  );
}
