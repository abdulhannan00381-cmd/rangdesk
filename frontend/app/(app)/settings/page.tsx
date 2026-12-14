"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Field, Pager } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Modal, PageHead, Seg, Skeleton, Tabs, useDebounced } from "@/components/ui";
import { api } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date } from "@/lib/fmt";

type Tab = "shop" | "receipts" | "users" | "audit" | "me" | "about";
const ROLES: Record<string, [string, string, string]> = {
  owner: ["Owner / admin", "مالک / ایڈمن", "Everything, including settings, users and costs"],
  manager: ["Manager", "مینیجر", "Sales, approvals, purchasing, stock, reports"],
  cashier: ["Cashier", "کیشیئر", "Billing, khata receipts, quotations — no costs"],
  inventory: ["Inventory staff", "اسٹاک عملہ", "Receiving, counts, transfers, tinting"],
  accountant: ["Accountant", "اکاؤنٹنٹ", "Expenses, journals, reports, supplier bills"],
};

export default function Page() {
  return <Suspense><Settings /></Suspense>;
}

function Settings() {
  const { tr, can } = useApp();
  const sp = useSearchParams();
  const opts: [Tab, string][] = [];
  if (can("settings")) opts.push(["shop", tr("Shop", "دکان")], ["receipts", tr("Receipts & billing", "رسید اور بلنگ")]);
  if (can("users")) opts.push(["users", tr("Users & roles", "صارفین اور کردار")]);
  if (can("audit")) opts.push(["audit", tr("Audit log", "آڈٹ لاگ")]);
  opts.push(["me", tr("My account", "میرا اکاؤنٹ")], ["about", tr("About & limits", "تعارف اور حدود")]);
  const [tab, setTab] = useState<Tab>((sp.get("tab") as Tab) || opts[0][0]);
  return (
    <main className="content">
      <PageHead title={tr("Settings", "ترتیبات")} sub={tr("Shop details, receipts, tax rate, users and the audit trail.", "دکان کی تفصیل، رسید، ٹیکس، صارفین اور آڈٹ۔")} />
      <Tabs value={tab} onChange={setTab} options={opts} />
      <div style={{ marginTop: 18 }}>
        {tab === "shop" && <ShopForm />}
        {tab === "receipts" && <ReceiptForm />}
        {tab === "users" && <Users />}
        {tab === "audit" && <Audit />}
        {tab === "me" && <Me />}
        {tab === "about" && <About />}
      </div>
    </main>
  );
}

function useSettingsForm() {
  const { settings, reloadSettings, toast, tr } = useApp();
  const onErr = useErr();
  const [f, setF] = useState<any>(null);
  useEffect(() => { if (settings && !f) setF({ ...settings }); }, [settings, f]);
  const save = async (keys: string[]) => {
    try {
      await api("settings", { method: "PATCH", body: Object.fromEntries(keys.map((k) => [k, f[k]])) });
      reloadSettings(); toast(tr("Settings saved", "ترتیبات محفوظ"), "ok");
    } catch (e) { onErr(e); }
  };
  return { f, setF, save };
}

function ShopForm() {
  const { tr, settings, reloadSettings } = useApp();
  const onErr = useErr();
  const { f, setF, save } = useSettingsForm();
  if (!f) return <Skeleton h={300} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const upload = async (file: File) => {
    const fd = new FormData(); fd.append("logo", file);
    try { await api("settings/logo", { form: fd }); reloadSettings(); } catch (e) { onErr(e); }
  };
  return (
    <div className="g g-main" style={{ alignItems: "start" }}>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="g g2">
          <Field label={tr("Shop name (English)", "دکان کا نام (انگریزی)")}><input className="input" value={f.name_en} onChange={(e) => set("name_en", e.target.value)} /></Field>
          <Field label={tr("Shop name (Urdu)", "دکان کا نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => set("name_ur", e.target.value)} /></Field>
          <Field label={tr("Address (English)", "پتہ (انگریزی)")}><input className="input" value={f.address_en} onChange={(e) => set("address_en", e.target.value)} /></Field>
          <Field label={tr("Address (Urdu)", "پتہ (اردو)")}><input className="input ur" dir="rtl" value={f.address_ur} onChange={(e) => set("address_ur", e.target.value)} /></Field>
          <Field label={tr("Phone", "فون")}><input className="input num" dir="ltr" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
          <Field label={tr("NTN / STRN (printed only)", "NTN / STRN (صرف پرنٹ)")}><input className="input num" value={f.tax_id} onChange={(e) => set("tax_id", e.target.value)} /></Field>
          <Field label={tr("Financial year starts", "مالی سال کا آغاز")}><select className="input" value={f.fy_start_month} onChange={(e) => set("fy_start_month", +e.target.value)}>{["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></Field>
        </div>
        <div className="row" style={{ gap: 18, flexWrap: "wrap" }}>
          <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={f.batch_tracking} onChange={(e) => set("batch_tracking", e.target.checked)} />{tr("Record batch / lot numbers on receiving", "وصولی پر بیچ نمبر درج کریں")}</label>
        </div>
        <button className="btn pri" style={{ alignSelf: "flex-start" }} onClick={() => save(["name_en", "name_ur", "address_en", "address_ur", "phone", "tax_id", "fy_start_month", "batch_tracking"])}>{tr("Save shop details", "دکان کی تفصیل محفوظ کریں")}</button>
      </section>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 className="h2">{tr("Logo", "لوگو")}</h2>
        <div style={{ height: 120, borderRadius: 14, background: "var(--sf2)", display: "grid", placeItems: "center" }}>
          {settings?.logo ? <img src={settings.logo} alt="" style={{ maxHeight: 100, maxWidth: "90%" }} /> : <span className="faint">{tr("No logo", "کوئی لوگو نہیں")}</span>}
        </div>
        <label className="btn"><Icon name="download" size={16} style={{ transform: "rotate(180deg)" }} />{tr("Upload PNG/JPG", "PNG/JPG اپلوڈ")}<input type="file" accept="image/png,image/jpeg" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} /></label>
        <div className="faint" style={{ fontSize: 12 }}>{tr("Use your own logo only. Prints in black on thermal receipts.", "صرف اپنا لوگو استعمال کریں۔ رسید پر سیاہ پرنٹ ہوتا ہے۔")}</div>
        <h2 className="h2" style={{ marginTop: 8 }}>{tr("Locations", "مقامات")}</h2>
        {settings?.locations.map((l) => <div key={l.id} className="row" style={{ fontSize: 13.5 }}><Icon name={l.kind === "shop" ? "store" : "box"} size={16} /><span style={{ flex: 1 }}>{l.name_en} <span className="ur muted">{l.name_ur}</span></span><Badge cls="b-mu">{l.code}</Badge></div>)}
      </section>
    </div>
  );
}

function ReceiptForm() {
  const { tr } = useApp();
  const { f, setF, save } = useSettingsForm();
  if (!f) return <Skeleton h={300} />;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  return (
    <div className="g g2" style={{ alignItems: "start" }}>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="h2">{tr("Receipts", "رسیدیں")}</h2>
        <Field label={tr("Default paper", "طے شدہ کاغذ")}><Seg value={f.receipt_width} onChange={(v) => set("receipt_width", v)} label="width" options={[["80", "80 mm"], ["58", "58 mm"], ["a4", "A4"]]} /></Field>
        <Field label={tr("Receipt language", "رسید کی زبان")}><Seg value={f.receipt_language} onChange={(v) => set("receipt_language", v)} label="lang" options={[["en", "English"], ["ur", "اردو"], ["bi", tr("Both", "دونوں")]]} /></Field>
        <Field label={tr("Footer (English)", "فوٹر (انگریزی)")}><input className="input" value={f.receipt_footer_en} onChange={(e) => set("receipt_footer_en", e.target.value)} /></Field>
        <Field label={tr("Footer (Urdu)", "فوٹر (اردو)")}><input className="input ur" dir="rtl" value={f.receipt_footer_ur} onChange={(e) => set("receipt_footer_ur", e.target.value)} /></Field>
        <div className="faint" style={{ fontSize: 12 }}>{tr("Receipts print through the browser's print dialog to any installed thermal or A4 printer. Silent (no-dialog) printing is not included.", "رسید براؤزر کے پرنٹ ڈائیلاگ سے کسی بھی پرنٹر پر۔ بغیر ڈائیلاگ پرنٹنگ شامل نہیں۔")}</div>
        <button className="btn pri" style={{ alignSelf: "flex-start" }} onClick={() => save(["receipt_width", "receipt_language", "receipt_footer_en", "receipt_footer_ur"])}>{tr("Save", "محفوظ کریں")}</button>
      </section>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="h2">{tr("Billing rules", "بلنگ کے اصول")}</h2>
        <div className="g g2">
          <Field label={tr("Tax label", "ٹیکس لیبل")}><input className="input" value={f.tax_label} onChange={(e) => set("tax_label", e.target.value)} /></Field>
          <Field label={tr("Tax rate %", "ٹیکس شرح %")} hint={tr("Set by you. 0 if you don't charge tax.", "آپ خود طے کریں۔ ٹیکس نہیں تو 0۔")}><input className="input num" inputMode="decimal" value={f.tax_rate} onChange={(e) => set("tax_rate", e.target.value)} /></Field>
          <Field label={tr("Cashier max discount %", "کیشیئر زیادہ سے زیادہ رعایت %")} hint={tr("Above this a manager must approve.", "اس سے زیادہ پر مینیجر کی منظوری۔")}><input className="input num" inputMode="decimal" value={f.cashier_max_discount_pct} onChange={(e) => set("cashier_max_discount_pct", e.target.value)} /></Field>
          <Field label={tr("Over credit limit", "ادھار حد سے زیادہ")}><select className="input" value={f.credit_limit_mode} onChange={(e) => set("credit_limit_mode", e.target.value)}><option value="override">{tr("Manager approval required", "مینیجر منظوری لازمی")}</option><option value="warn">{tr("Warn only", "صرف انتباہ")}</option></select></Field>
        </div>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={f.allow_negative_stock} onChange={(e) => set("allow_negative_stock", e.target.checked)} />{tr("Allow selling below zero stock (not recommended)", "صفر سے کم اسٹاک پر فروخت (تجویز نہیں)")}</label>
        <div className="row" style={{ padding: 12, borderRadius: 12, background: "var(--sf2)", fontSize: 12.5, gap: 8 }}><Icon name="info" size={16} />{tr("FBR integration: not available. Tax amounts are internal only.", "FBR انضمام: دستیاب نہیں۔ ٹیکس رقم صرف اندرونی ہے۔")}</div>
        <button className="btn pri" style={{ alignSelf: "flex-start" }} onClick={() => save(["tax_label", "tax_rate", "cashier_max_discount_pct", "credit_limit_mode", "allow_negative_stock"])}>{tr("Save", "محفوظ کریں")}</button>
      </section>
    </div>
  );
}

function Users() {
  const { tr, lang, user } = useApp();
  const onErr = useErr();
  const list = useApi<any[]>("users");
  const [edit, setEdit] = useState<any | null>(null);
  const toggle = async (u: any) => { try { await api(`users/${u.id}`, { method: "PATCH", body: { is_active: !u.is_active } }); list.reload(); } catch (e) { onErr(e); } };
  return (
    <>
      <div className="row" style={{ justifyContent: "flex-end", marginBottom: 14 }}><button className="btn pri" onClick={() => setEdit({})}><Icon name="plus" size={16} />{tr("Add user", "صارف شامل کریں")}</button></div>
      <ErrorBox error={list.error} />
      <div className="g g3">
        {list.data?.map((u) => (
          <div key={u.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10, opacity: u.is_active ? 1 : 0.6 }}>
            <div className="row"><span className="avatar" style={{ background: "linear-gradient(135deg,#00806B,#0B5C4E)", color: "#fff" }}>{(u.name || u.username).slice(0, 2).toUpperCase()}</span>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 800 }}>{lang === "ur" && u.name_ur ? u.name_ur : u.name}</div><div className="num muted" style={{ fontSize: 12 }}>@{u.username}</div></div>
              {!u.is_active && <Badge cls="b-mu">{tr("Disabled", "غیر فعال")}</Badge>}</div>
            <div><Badge cls="b-ac">{tr(ROLES[u.role]?.[0] || u.role, ROLES[u.role]?.[1] || u.role)}</Badge></div>
            <div className="faint" style={{ fontSize: 12 }}>{ROLES[u.role]?.[2]}</div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => setEdit(u)}>{tr("Edit / reset password", "ترمیم / پاس ورڈ")}</button>
              {u.id !== user?.id && <button className="btn sm" onClick={() => toggle(u)}>{u.is_active ? tr("Disable", "غیر فعال") : tr("Enable", "فعال")}</button>}
            </div>
          </div>
        ))}
      </div>
      {edit && <UserForm u={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
    </>
  );
}

function UserForm({ u, onClose, onSaved }: { u: any | null; onClose: () => void; onSaved: () => void }) {
  const { tr } = useApp();
  const onErr = useErr();
  const [f, setF] = useState({ username: u?.username || "", first_name: u?.first_name || "", last_name: u?.last_name || "", name_ur: u?.name_ur || "", role: u?.role || "cashier", password: "" });
  const save = async () => {
    try {
      const body: any = { ...f };
      if (u) { delete body.username; if (!body.password) delete body.password; }
      await api(u ? `users/${u.id}` : "users", { method: u ? "PATCH" : "POST", body }); onSaved();
    } catch (e) { onErr(e); }
  };
  return (
    <Modal title={u ? `${tr("Edit", "ترمیم")} @${u.username}` : tr("Add user", "صارف شامل کریں")} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!f.username || (!u && f.password.length < 8)} onClick={save}>{tr("Save", "محفوظ کریں")}</button></>}>
      {!u && <Field label={tr("Username", "یوزرنیم")}><input className="input num" dir="ltr" autoComplete="off" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.trim() })} /></Field>}
      <div className="g g2">
        <Field label={tr("First name", "پہلا نام")}><input className="input" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} /></Field>
        <Field label={tr("Last name", "آخری نام")}><input className="input" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} /></Field>
      </div>
      <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => setF({ ...f, name_ur: e.target.value })} /></Field>
      <Field label={tr("Role", "کردار")}><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{tr(v[0], v[1])} — {v[2]}</option>)}</select></Field>
      <Field label={u ? tr("New password (leave empty to keep)", "نیا پاس ورڈ (خالی چھوڑیں تو وہی)") : tr("Password (min 8 characters)", "پاس ورڈ (کم از کم 8 حروف)")}><input className="input" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
    </Modal>
  );
}

function Audit() {
  const { tr } = useApp();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [page, setPage] = useState(1);
  const { data } = useApi<any>(`audit?action=${encodeURIComponent(dq)}&page=${page}`);
  return (
    <>
      <label className="search" style={{ background: "var(--sf)", marginBottom: 14 }}><Icon name="search" style={{ color: "var(--mu)" }} /><input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={tr("Filter by action, e.g. login, refund, price", "عمل سے فلٹر کریں")} aria-label={tr("Search", "تلاش")} /></label>
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("When", "کب")}</th><th>{tr("User", "صارف")}</th><th>{tr("Action", "عمل")}</th><th className="hide-sm">{tr("Object", "شے")}</th><th className="hide-md">{tr("Detail", "تفصیل")}</th></tr></thead>
          <tbody>{data?.results.map((a: any) => (
            <tr key={a.id}><td className="num">{date(a.at, true)}</td><td>{a.user}</td><td><Badge cls={a.action.includes("fail") ? "b-dg" : a.action.includes("approv") || a.action.includes("override") ? "b-wa" : "b-mu"}>{a.action}</Badge></td>
              <td className="num hide-sm">{a.object_type} {a.object_id}</td><td className="hide-md faint num" style={{ fontSize: 11.5, maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{JSON.stringify(a.detail)}</td></tr>
          ))}</tbody>
        </table></div>
        {data?.count === 0 && <Empty title={tr("No entries", "کوئی اندراج نہیں")} />}
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
    </>
  );
}

function Me() {
  const { tr, user, lang, setLang, dark, toggleTheme, toast } = useApp();
  const onErr = useErr();
  const [cur, setCur] = useState("");
  const [nw, setNw] = useState("");
  const [nw2, setNw2] = useState("");
  const change = async () => {
    try { await api("auth/me", { method: "PATCH", body: { current_password: cur, new_password: nw } }); setCur(""); setNw(""); setNw2(""); toast(tr("Password changed", "پاس ورڈ تبدیل"), "ok"); } catch (e) { onErr(e); }
  };
  return (
    <div className="g g2" style={{ alignItems: "start" }}>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="h2">{user?.name} <span className="num muted" style={{ fontWeight: 600 }}>@{user?.username}</span></h2>
        <Field label={tr("Language", "زبان")}><Seg value={lang} onChange={setLang} label="lang" options={[["en", "English"], ["ur", "اردو"]]} /></Field>
        <Field label={tr("Theme", "تھیم")}><Seg value={dark ? "dark" : "light"} onChange={(v) => (v === "dark") !== dark && toggleTheme()} label="theme" options={[["light", tr("Light", "روشن")], ["dark", tr("Dark", "تاریک")]]} /></Field>
      </section>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="h2">{tr("Change password", "پاس ورڈ تبدیل کریں")}</h2>
        <Field label={tr("Current password", "موجودہ پاس ورڈ")}><input className="input" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label={tr("New password", "نیا پاس ورڈ")}><input className="input" type="password" autoComplete="new-password" value={nw} onChange={(e) => setNw(e.target.value)} /></Field>
        <Field label={tr("Repeat new password", "نیا پاس ورڈ دوبارہ")}><input className="input" type="password" autoComplete="new-password" value={nw2} onChange={(e) => setNw2(e.target.value)} aria-invalid={!!nw2 && nw !== nw2} /></Field>
        <button className="btn pri" style={{ alignSelf: "flex-start" }} disabled={!cur || nw.length < 8 || nw !== nw2} onClick={change}>{tr("Change password", "پاس ورڈ تبدیل کریں")}</button>
      </section>
    </div>
  );
}

function About() {
  const { tr } = useApp();
  const items: [string, string][] = [
    ["Payment methods (cash, bank, card, JazzCash, Easypaisa) are recorded only. No payment gateway is connected and no money is moved.", "ادائیگی کے طریقے صرف درج ہوتے ہیں۔ کوئی گیٹ وے منسلک نہیں۔"],
    ["No FBR / POS integration. Tax uses the rate you set and is for internal records.", "FBR سے کوئی رابطہ نہیں۔ ٹیکس صرف اندرونی ریکارڈ کے لیے۔"],
    ["Tinting is manual. The app does not control or read a tinting machine.", "ٹنٹنگ دستی ہے۔ مشین سے کوئی رابطہ نہیں۔"],
    ["Printing uses the browser print dialog. There is no silent / background printing bridge.", "پرنٹنگ براؤزر ڈائیلاگ سے۔ خودکار پرنٹنگ نہیں۔"],
    ["Demo prices, products and shade names are illustrative, not verified manufacturer data. Brand names appear only where the product family is publicly listed.", "ڈیمو قیمتیں اور شیڈ صرف مثال ہیں، تصدیق شدہ نہیں۔"],
    ["Screen colour swatches are approximate and are not a colour match.", "اسکرین کے رنگ تقریبی ہیں۔"],
    ["Works on the shop's local network; offline sales without the server are not supported.", "دکان کے لوکل نیٹ ورک پر چلتا ہے؛ سرور کے بغیر فروخت ممکن نہیں۔"],
  ];
  return (
    <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 820 }}>
      <h2 className="h2">RangDesk · رنگ ڈیسک</h2>
      <div className="muted" style={{ fontSize: 13.5 }}>{tr("Point of sale and back office for a paint shop. What it deliberately does not do:", "پینٹ شاپ کے لیے POS اور بیک آفس۔ یہ کیا نہیں کرتا:")}</div>
      {items.map(([en, ur], i) => <div key={i} className="row" style={{ alignItems: "flex-start", gap: 10, fontSize: 13.5 }}><Icon name="info" size={16} style={{ color: "var(--in)", marginTop: 3 }} /><span>{tr(en, ur)}</span></div>)}
    </section>
  );
}
