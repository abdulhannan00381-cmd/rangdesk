"use client";

import { useEffect, useRef, useState } from "react";
import { useApp } from "@/lib/app";
import { ApiError } from "@/lib/api";
import { isLight } from "@/lib/fmt";
import { Icon } from "./Icon";

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="ph">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row" style={{ flexWrap: "wrap" }}>{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide, sub, role = "dialog" }: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean; sub?: string; role?: "dialog" | "alertdialog";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { tr } = useApp();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current?.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea,button.pri") || ref.current;
    el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && ref.current) {
        const f = ref.current.querySelectorAll<HTMLElement>("button:not([disabled]),input:not([disabled]),select,textarea,a[href]");
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
        else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={"dlg" + (wide ? " wide" : "")} role={role} aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="h2" style={{ fontSize: 17 }}>{title}</div>
            {sub && <div className="muted" style={{ fontSize: 13 }}>{sub}</div>}
          </div>
          <button className="btn icon sm" onClick={onClose} aria-label={tr("Close", "بند کریں")}><Icon name="x" size={16} stroke={2.2} /></button>
        </div>
        <div className="body">{children}</div>
        {footer && <div className="row" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ title, body, onYes, onNo, yes, danger }: { title: string; body: string; onYes: () => void; onNo: () => void; yes: string; danger?: boolean }) {
  const { tr } = useApp();
  return (
    <Modal title={title} onClose={onNo} role="alertdialog"
      footer={<><button className="btn" onClick={onNo}>{tr("Cancel", "منسوخ")}</button>
        <button className="btn pri" onClick={onYes} style={danger ? { background: "var(--dg)", borderColor: "var(--dg)", boxShadow: "none" } : undefined}>{yes}</button></>}>
      <div className="muted" style={{ fontSize: 13.5 }}>{body}</div>
    </Modal>
  );
}

export function ApprovalDialog() {
  const { approvalReq, tr } = useApp();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  if (!approvalReq) return null;
  const label: Record<string, [string, string]> = {
    credit_override: ["This bill goes over the customer's credit limit.", "یہ بل گاہک کی ادھار حد سے زیادہ ہے۔"],
    discount_over_limit: ["This discount is above the cashier limit.", "یہ رعایت کیشیئر کی حد سے زیادہ ہے۔"],
    refund: ["Returns and refunds need a manager.", "واپسی اور ریفنڈ کے لیے مینیجر درکار ہے۔"],
  };
  const why = label[approvalReq.perm] || ["A manager must approve this.", "اس کے لیے مینیجر کی منظوری درکار ہے۔"];
  const done = (v: { username: string; password: string } | null) => { approvalReq.resolve(v); setU(""); setP(""); };
  return (
    <Modal title={tr("Manager approval", "مینیجر کی منظوری")} sub={tr(why[0], why[1])} onClose={() => done(null)}
      footer={<><button className="btn" onClick={() => done(null)}>{tr("Cancel", "منسوخ")}</button>
        <button className="btn pri" disabled={!u || !p} onClick={() => done({ username: u, password: p })}>{tr("Approve", "منظور کریں")}</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); if (u && p) done({ username: u, password: p }); }} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <label className="field">{tr("Manager username", "مینیجر یوزرنیم")}<input className="input" autoComplete="off" value={u} onChange={(e) => setU(e.target.value)} /></label>
        <label className="field">{tr("Password", "پاس ورڈ")}<input className="input" type="password" autoComplete="off" value={p} onChange={(e) => setP(e.target.value)} /></label>
        <div className="faint" style={{ fontSize: 12 }}>{tr("The approval is recorded in the audit log under the manager's name.", "منظوری مینیجر کے نام سے آڈٹ لاگ میں درج ہوتی ہے۔")}</div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={"toast" + (t.kind === "err" ? " err-t" : t.kind === "ok" ? " ok-t" : "")}>
          <Icon name={t.kind === "err" ? "alert" : t.kind === "ok" ? "check" : "info"} size={17} />
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Badge({ cls, children, dot = true }: { cls: string; children: React.ReactNode; dot?: boolean }) {
  return <span className={"badge " + cls}>{dot && <i />}{children}</span>;
}

export function Swatch({ hex, size = 14, radius = 4 }: { hex?: string; size?: number; radius?: number }) {
  return <span aria-hidden="true" className="sw" style={{ width: size, height: size, borderRadius: radius, background: hex || "var(--sf3)" }} />;
}

export function Empty({ title, sub, icon = "box", children }: { title: string; sub?: string; icon?: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <Icon name={icon} size={44} stroke={1.3} style={{ color: "var(--fa)" }} />
      <div className="h2" style={{ color: "var(--tx)" }}>{title}</div>
      {sub && <div style={{ fontSize: 13, maxWidth: 360 }}>{sub}</div>}
      {children}
    </div>
  );
}

export function Skeleton({ h = 18, w = "100%", r = 8 }: { h?: number; w?: number | string; r?: number }) {
  return <div className="skel" style={{ height: h, width: w, borderRadius: r }} />;
}

export function ErrorBox({ error, onRetry }: { error: ApiError | null; onRetry?: () => void }) {
  const { tr } = useApp();
  if (!error) return null;
  return (
    <div className="card pad row" role="alert" style={{ borderColor: "var(--dg)", gap: 12 }}>
      <Icon name="alert" style={{ color: "var(--dg)" }} />
      <div style={{ flex: 1 }}>{error.status === 403 ? tr("Your role cannot open this.", "آپ کا کردار اسے نہیں کھول سکتا۔") : error.message}</div>
      {onRetry && error.status !== 403 && <button className="btn sm" onClick={onRetry}>{tr("Retry", "دوبارہ")}</button>}
    </div>
  );
}

export function Meter({ value, max, color = "var(--ac)", h = 8 }: { value: number; max: number; color?: string; h?: number }) {
  const p = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : value > 0 ? 100 : 0;
  return <div className="meter" style={{ height: h }} role="img" aria-label={`${Math.round(p)}%`}><i style={{ width: `${p}%`, background: color }} /></div>;
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: [T, string, number?][]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {options.map(([v, l, n]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}>
          {l}{n !== undefined && <span className="badge b-mu num" style={{ marginInlineStart: 6, height: 20 }}>{n}</span>}
        </button>
      ))}
    </div>
  );
}

export function ProductArt({ kind, hex, size = 74 }: { kind: string; hex?: string; size?: number }) {
  const c = hex || "#C9CFCC";
  return (
    <svg aria-hidden="true" width={size} height={size * 1.08} viewBox="0 0 74 80" style={{ filter: "drop-shadow(0 6px 8px rgba(0,0,0,.12))" }}>
      {kind === "bag" ? (
        <>
          <path d="M14 10h46l5 64H9z" fill="#F1ECE2" stroke="#A9A291" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M14 10l3 7h40l3-7" fill="none" stroke="#A9A291" strokeWidth="1.2" />
          <rect x="19" y="32" width="36" height="24" rx="4" fill={c === "#ECE8DF" ? "#C9B994" : c} />
          <path d="M24 40h26M24 47h16" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity=".8" />
        </>
      ) : kind === "bottle" ? (
        <>
          <rect x="29" y="4" width="16" height="10" rx="3" fill="#5E6A66" />
          <path d="M27 14h20l8 13v44a5 5 0 0 1-5 5H24a5 5 0 0 1-5-5V27z" fill="#EEF3F2" stroke="#A9B0AC" strokeWidth="1.2" />
          <rect x="22" y="36" width="30" height="26" rx="4" fill={isLight(c) ? "#7FB3C4" : c} />
          <rect x="24" y="20" width="4" height="48" rx="2" fill="#FFFFFF" opacity=".6" />
        </>
      ) : kind === "tool" ? (
        <>
          <rect x="27" y="4" width="20" height="30" rx="5" fill={hex || "#C89B5D"} />
          <path d="M27 26h20" stroke="rgba(0,0,0,.18)" strokeWidth="1.5" />
          <rect x="25" y="33" width="24" height="9" rx="2" fill="#B8BFBC" />
          <path d="M33 42h8v30a4 4 0 0 1-8 0z" fill="#8A6A45" />
        </>
      ) : (
        <>
          <path d="M20 12c0-6 34-6 34 0" fill="none" stroke="#8E9894" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M9 16v52c0 4 12.5 7 28 7s28-3 28-7V16" fill="#F4F2EE" stroke="#A9B0AC" strokeWidth="1.2" />
          <path d="M9 30c0 4 12.5 7 28 7s28-3 28-7v24c0 4-12.5 7-28 7S9 58 9 54z" fill={c} />
          <path d="M9 30c0 4 12.5 7 28 7s28-3 28-7" fill="none" stroke="rgba(0,0,0,.12)" strokeWidth="1" />
          <ellipse cx="37" cy="16" rx="28" ry="7" fill="#E6E9E8" stroke="#A9B0AC" strokeWidth="1.2" />
          <ellipse cx="37" cy="16" rx="20" ry="4.2" fill="#D3D8D6" />
          <rect x="14" y="20" width="5" height="44" rx="2.5" fill="#FFFFFF" opacity=".55" />
        </>
      )}
    </svg>
  );
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export const METHODS: { id: string; en: string; ur: string; dot: string }[] = [
  { id: "cash", en: "Cash", ur: "نقد", dot: "#0F7A43" },
  { id: "bank", en: "Bank", ur: "بینک", dot: "#3D6FD1" },
  { id: "card", en: "Card", ur: "کارڈ", dot: "#5A6560" },
  { id: "jazzcash", en: "JazzCash", ur: "جاز کیش", dot: "#C2532E" },
  { id: "easypaisa", en: "Easypaisa", ur: "ایزی پیسہ", dot: "#14A88C" },
];

export function methodLabel(m: string, ur: boolean) {
  if (m === "udhaar" || m === "khata") return ur ? "ادھار (کھاتہ)" : m === "khata" ? "Khata credit" : "Udhaar";
  const x = METHODS.find((x) => x.id === m);
  return x ? (ur ? x.ur : x.en) : m;
}

export function StatusBadge({ s }: { s: string }) {
  const { tr } = useApp();
  const m: Record<string, [string, string, string]> = {
    paid: ["b-ok", "Paid", "ادا شدہ"], credit: ["b-wa", "On credit", "ادھار"], partial_return: ["b-in", "Part returned", "جزوی واپسی"], returned: ["b-mu", "Returned", "واپس"],
  };
  const x = m[s] || ["b-mu", s, s];
  return <Badge cls={x[0]}>{tr(x[1], x[2])}</Badge>;
}

