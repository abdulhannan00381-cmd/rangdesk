"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useApi, useApp } from "@/lib/app";
import { rs, time } from "@/lib/fmt";
import { Icon, ICONS } from "./Icon";
import { ApprovalDialog, Modal, Toasts, useDebounced } from "./ui";

type NavKey = "dashboard" | "billing" | "sales" | "quotations" | "khata" | "inventory" | "purchases" | "tinting" | "reports" | "accounts" | "settings";
const NAV: Record<NavKey, { en: string; ur: string; href: string; perm?: string | string[] }> = {
  dashboard: { en: "Dashboard", ur: "ڈیش بورڈ", href: "/dashboard" },
  billing: { en: "Billing (POS)", ur: "بلنگ (POS)", href: "/billing", perm: "sell" },
  sales: { en: "Invoices & returns", ur: "انوائس و واپسی", href: "/sales", perm: "sell" },
  quotations: { en: "Quotations", ur: "کوٹیشن", href: "/quotations", perm: "quotations" },
  khata: { en: "Customers · Khata", ur: "گاہک · کھاتہ", href: "/khata" },
  inventory: { en: "Inventory", ur: "اسٹاک", href: "/inventory" },
  purchases: { en: "Purchases", ur: "خریداری", href: "/purchases", perm: ["purchase_order", "supplier_bills", "stock_receive"] },
  tinting: { en: "Tinting", ur: "ٹنٹنگ", href: "/tinting", perm: "tinting" },
  reports: { en: "Reports", ur: "رپورٹس", href: "/reports" },
  accounts: { en: "Accounts", ur: "حسابات", href: "/accounts", perm: ["journals", "reports", "expenses"] },
  settings: { en: "Settings", ur: "ترتیبات", href: "/settings" },
};
const SECTIONS: [string, string, NavKey[]][] = [
  ["Overview", "جائزہ", ["dashboard"]],
  ["Sales", "فروخت", ["billing", "sales", "quotations", "khata"]],
  ["Stock", "اسٹاک", ["inventory", "purchases", "tinting"]],
  ["Finance", "مالیات", ["reports", "accounts"]],
  ["System", "نظام", ["settings"]],
];

function allowed(can: (p: string) => boolean, k: NavKey) {
  const p = NAV[k].perm;
  if (!p) return true;
  return Array.isArray(p) ? p.some(can) : can(p);
}

function useActive(): NavKey {
  const path = usePathname() || "";
  const k = (Object.keys(NAV) as NavKey[]).find((key) => path.startsWith(NAV[key].href));
  return k || "dashboard";
}

export function Shell({ children }: { children: React.ReactNode }) {
  const { lang, dark, user } = useApp();
  return (
    <div className={"rd" + (dark ? " dark" : "")} dir={lang === "ur" ? "rtl" : "ltr"} lang={lang}>
      <div className="app">
        <Sidebar />
        <div className="mainc">
          <Topbar />
          {user ? children : null}
        </div>
      </div>
      <BottomNav />
      <ApprovalDialog />
      <Toasts />
    </div>
  );
}

function Sidebar() {
  const { tr, can, shiftTick } = useApp();
  const active = useActive();
  const counts = useApi<{ low_stock: number; quotes_open: number; khata_overdue: number; mixes_ready: number }>("nav-counts", [active]);
  const shift = useApi<any>("shifts/current", [shiftTick]);
  const cnt: Partial<Record<NavKey, number>> = {
    inventory: counts.data?.low_stock, quotations: counts.data?.quotes_open, khata: counts.data?.khata_overdue, tinting: counts.data?.mixes_ready,
  };
  return (
    <nav className="side" aria-label={tr("Modules", "ماڈیولز")}>
      <Link href="/dashboard" className="brand" aria-label="RangDesk">
        <span className="mark" aria-hidden="true"><i style={{ background: "#00A383" }} /><i style={{ background: "#E0A23A" }} /><i style={{ background: "#D2603A" }} /><i style={{ background: "#EFE8D8" }} /></span>
        <span className="bt"><b>RangDesk</b><small>رنگ ڈیسک</small></span>
      </Link>
      {SECTIONS.map(([en, ur, keys]) => {
        const visible = keys.filter((k) => allowed(can, k));
        if (!visible.length) return null;
        return (
          <div key={en} style={{ display: "contents" }}>
            <div className="sec">{tr(en, ur)}</div>
            {visible.map((k) => (
              <Link key={k} href={NAV[k].href} aria-current={k === active ? "page" : undefined} title={tr(NAV[k].en, NAV[k].ur)}>
                <Icon name={k} size={20} stroke={1.8} />
                <span className="lbl">{tr(NAV[k].en, NAV[k].ur)}</span>
                {!!cnt[k] && <span className="cnt">{cnt[k]}</span>}
              </Link>
            ))}
          </div>
        );
      })}
      <div className="foot">
        {shift.data ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", fontWeight: 700 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#3DDBB9", boxShadow: "0 0 0 4px rgba(61,219,185,.15)" }} />
              {tr("Shift open", "شفٹ کھلی ہے")}
            </div>
            <div style={{ marginTop: 4 }}>{tr("since", "سے")} <span className="num">{time(shift.data.opened_at)}</span> · <span className="num">{shift.data.invoices}</span> {tr("bills", "بل")}</div>
          </>
        ) : (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 8, color: "#fff", fontWeight: 700 }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#F0B25C" }} />{tr("No open shift", "کوئی شفٹ کھلی نہیں")}
            </div>
            <div style={{ marginTop: 4 }}>{tr("Open one from Billing", "بلنگ سے شفٹ کھولیں")}</div>
          </>
        )}
      </div>
    </nav>
  );
}

function BottomNav() {
  const { tr, can } = useApp();
  const active = useActive();
  const [more, setMore] = useState(false);
  const keys: NavKey[] = (["dashboard", "billing", "khata", "inventory"] as NavKey[]).filter((k) => allowed(can, k));
  const short: Partial<Record<NavKey, [string, string]>> = { billing: ["Billing", "بلنگ"], khata: ["Khata", "کھاتہ"] };
  return (
    <>
      <nav className="bnav" aria-label={tr("Modules", "ماڈیولز")}>
        {keys.map((k) => (
          <Link key={k} href={NAV[k].href} aria-current={k === active ? "page" : undefined}>
            <svg aria-hidden="true" width="34" height="28" viewBox="-5 -2 34 28" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICON_PATH(k)} /></svg>
            <span>{short[k] ? tr(short[k]![0], short[k]![1]) : tr(NAV[k].en, NAV[k].ur)}</span>
          </Link>
        ))}
        <a href="#more" onClick={(e) => { e.preventDefault(); setMore(true); }} aria-current={keys.includes(active) ? undefined : "page"}>
          <svg aria-hidden="true" width="34" height="28" viewBox="-5 -2 34 28" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M5 12h.01M12 12h.01M19 12h.01" /></svg>
          <span>{tr("More", "مزید")}</span>
        </a>
      </nav>
      {more && (
        <Modal title={tr("All modules", "تمام ماڈیولز")} onClose={() => setMore(false)}>
          <div className="g g2" style={{ gap: 8, gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
            {(Object.keys(NAV) as NavKey[]).filter((k) => allowed(can, k)).map((k) => (
              <Link key={k} href={NAV[k].href} className="opt" aria-pressed={k === active} onClick={() => setMore(false)}>
                <Icon name={k} size={20} />{tr(NAV[k].en, NAV[k].ur)}
              </Link>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}

function ICON_PATH(k: string) {
  return ICONS[k];
}

function Topbar() {
  const { tr, lang, setLang, dark, toggleTheme, user, setUser, settings } = useApp();
  const router = useRouter();
  const [menu, setMenu] = useState(false);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const dq = useDebounced(q.trim(), 220);
  const [res, setRes] = useState<{ sales: any[]; customers: any[]; skus: any[] } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const ping = () => api("health").then(() => setOnline(true)).catch(() => setOnline(false));
    ping();
    const t = setInterval(ping, 20000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); inputRef.current?.focus(); setOpen(true); }
    };
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) { setOpen(false); setMenu(false); } };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onClick); };
  }, []);

  useEffect(() => {
    if (dq.length < 2) { setRes(null); return; }
    let alive = true;
    const enc = encodeURIComponent(dq);
    Promise.all([
      api(`sales?search=${enc}&page_size=5`).then((r: any) => r.results).catch(() => []),
      api(`customers?search=${enc}`).then((r: any) => r.slice(0, 5)).catch(() => []),
      api(`skus?search=${enc}`).then((r: any) => r.slice(0, 6)).catch(() => []),
    ]).then(([sales, customers, skus]) => alive && setRes({ sales, customers, skus }));
    return () => { alive = false; };
  }, [dq]);

  const go = (href: string) => { setOpen(false); setQ(""); router.push(href); };
  const logout = async () => {
    await api("auth/logout", { method: "POST" }).catch(() => {});
    setUser(null);
    router.replace("/login");
  };
  const initials = (user?.name || "?").split(" ").map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const roleName: Record<string, [string, string]> = { owner: ["Owner · Admin", "مالک / ایڈمن"], manager: ["Manager", "مینیجر"], cashier: ["Cashier", "کیشیئر"], inventory: ["Inventory", "اسٹاک"], accountant: ["Accountant", "اکاؤنٹنٹ"] };
  const loc = settings?.locations?.find((l) => l.kind === "shop");
  const ur = lang === "ur";

  return (
    <header className="top" ref={boxRef}>
      <div className="hide-sm" style={{ position: "relative", flex: 1, maxWidth: 520 }}>
        <label className="search" style={{ maxWidth: "none" }}>
          <Icon name="search" style={{ color: "var(--mu)" }} />
          <span className="sr">{tr("Search", "تلاش")}</span>
          <input ref={inputRef} value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
            placeholder={tr("Search invoices, customers, products or SKU…", "انوائس، گاہک، پروڈکٹ یا SKU تلاش کریں…")} />
          <span className="kbd">Ctrl K</span>
        </label>
        {open && res && (
          <div className="gsearch" role="listbox">
            {!res.sales.length && !res.customers.length && !res.skus.length && <div className="muted" style={{ padding: 12 }}>{tr("No matches", "کچھ نہیں ملا")}</div>}
            {!!res.sales.length && <div className="grp">{tr("Invoices", "انوائس")}</div>}
            {res.sales.map((s) => (
              <button key={"s" + s.id} className="list-item" onClick={() => go(`/sales?id=${s.id}`)}>
                <Icon name="billing" /><span style={{ flex: 1 }}><span className="num" style={{ fontWeight: 700 }}>{s.number}</span> · {s.customer_name}</span><span className="num">{rs(s.total)}</span>
              </button>
            ))}
            {!!res.customers.length && <div className="grp">{tr("Customers", "گاہک")}</div>}
            {res.customers.map((c) => (
              <button key={"c" + c.id} className="list-item" onClick={() => go(`/khata?id=${c.id}`)}>
                <Icon name="user" /><span style={{ flex: 1 }}>{ur && c.name_ur ? c.name_ur : c.name_en} <span className="num muted">{c.phone}</span></span><span className="num" style={{ color: c.balance > 0 ? "var(--wa)" : undefined }}>{rs(c.balance)}</span>
              </button>
            ))}
            {!!res.skus.length && <div className="grp">{tr("Products", "پروڈکٹس")}</div>}
            {res.skus.map((s) => (
              <button key={"p" + s.id} className="list-item" onClick={() => go(`/inventory?sku=${s.id}`)}>
                <span className="sw" style={{ background: s.swatch || "var(--sf3)" }} /><span style={{ flex: 1 }}>{ur ? s.name_ur : s.name_en} {ur ? s.shade_ur : s.shade_en} · {ur ? s.pack_ur || s.pack_en : s.pack_en} <span className="num faint">{s.sku}</span></span><span className="num">{rs(s.price)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <Link href="/dashboard" className="only-sm row" style={{ gap: 8, fontWeight: 800 }} aria-label="RangDesk">
        <span className="mark" aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 9, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 2, padding: 5, background: "var(--sb)" }}>
          <i style={{ background: "#00A383", borderRadius: 2 }} /><i style={{ background: "#E0A23A", borderRadius: 2 }} /><i style={{ background: "#D2603A", borderRadius: 2 }} /><i style={{ background: "#EFE8D8", borderRadius: 2 }} />
        </span>
        <span className="num">RangDesk</span>
      </Link>
      <div className="sp" />
      {loc && <span className="btn sm hide-md" style={{ cursor: "default" }}><Icon name="store" size={16} />{ur ? loc.name_ur || loc.name_en : loc.name_en}</span>}
      <span className={"badge hide-sm " + (online ? "b-ok" : "b-dg")} title={online ? tr("Connected to the shop server", "دکان کے سرور سے منسلک") : tr("Server not reachable", "سرور سے رابطہ نہیں")}>
        <i />{online ? tr("Server connected", "سرور منسلک") : tr("Offline", "آف لائن")}
      </span>
      <div className="seg" role="group" aria-label="Language">
        <button aria-pressed={lang === "en"} onClick={() => setLang("en")} style={{ fontFamily: "var(--f-lat)" }}>English</button>
        <button aria-pressed={lang === "ur"} onClick={() => setLang("ur")} style={{ fontFamily: "var(--f-ur)", fontSize: 13 }}>اردو</button>
      </div>
      <button className="btn icon" onClick={toggleTheme} aria-label={tr("Light / dark mode", "روشن / تاریک موڈ")} title={tr("Light / dark mode", "روشن / تاریک موڈ")}>
        <Icon name={dark ? "sun" : "moon"} size={19} />
      </button>
      <div style={{ position: "relative" }}>
        <button className="btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} style={{ padding: "0 10px 0 5px", gap: 10, height: 46, borderRadius: 14 }}>
          <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, background: "linear-gradient(135deg,#00806B,#0B5C4E)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 800, fontSize: 12.5, fontFamily: "var(--f-lat)" }}>{initials}</span>
          <span className="hide-md" style={{ textAlign: "start", lineHeight: 1.3 }}>
            <span style={{ display: "block", fontSize: 13 }}>{ur && user?.name_ur ? user.name_ur : user?.name}</span>
            <span style={{ display: "block", fontSize: 11.5, color: "var(--mu)", fontWeight: 600 }}>{user ? tr(...(roleName[user.role] || [user.role, user.role])) : ""}</span>
          </span>
        </button>
        {menu && (
          <div className="menu" role="menu">
            <Link href="/settings?tab=me" role="menuitem" onClick={() => setMenu(false)}><Icon name="user" />{tr("My account & password", "میرا اکاؤنٹ و پاس ورڈ")}</Link>
            <button role="menuitem" onClick={logout} style={{ color: "var(--dg)" }}><Icon name="logout" />{tr("Sign out", "سائن آؤٹ")}</button>
          </div>
        )}
      </div>
    </header>
  );
}
