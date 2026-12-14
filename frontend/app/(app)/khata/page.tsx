"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { ExportMenu, Field, MethodSelect, MoneyInput } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Meter, Modal, PageHead, Skeleton, Swatch, Tabs, methodLabel, useDebounced } from "@/components/ui";
import { api, newRef, openFile } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, rs } from "@/lib/fmt";

type Filter = "all" | "due" | "overdue" | "over_limit";

export default function Page() {
  return <Suspense><Khata /></Suspense>;
}

function Khata() {
  const { tr, lang, can } = useApp();
  const ur = lang === "ur";
  const sp = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [filter, setFilter] = useState<Filter>("all");
  const list = useApi<any[]>(`customers?search=${encodeURIComponent(dq)}&filter=${filter === "all" ? "" : filter}&sort=balance`);
  const sel = sp.get("id") ? +sp.get("id")! : null;
  const [adding, setAdding] = useState(false);
  const totals = (list.data || []).reduce((a, c) => ({ bal: a.bal + Math.max(0, num(c.balance)), od: a.od + num(c.overdue) }), { bal: 0, od: 0 });
  useEffect(() => {
    if (!sel && list.data?.length && typeof window !== "undefined" && window.innerWidth > 1100) router.replace(`/khata?id=${list.data[0].id}`);
  }, [list.data, sel, router]);

  return (
    <main className="content">
      <PageHead title={tr("Customers · Khata", "گاہک · کھاتہ")} sub={tr("Credit (udhaar) ledger for each customer. Payments reduce the balance; they are not sales.", "ہر گاہک کا ادھار کھاتہ۔ وصولی بیلنس کم کرتی ہے، یہ فروخت نہیں۔")}>
        {can("reports") && <ExportMenu path="reports/receivables" label={tr("Ageing report", "مدت رپورٹ")} />}
        {can("customers_edit") && <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{tr("New customer", "نیا گاہک")}</button>}
      </PageHead>
      <div className="g g3 kpis-sm" style={{ marginBottom: 18 }}>
        <div className="card kpi"><span className="lbl">{tr("Total receivable", "کل وصولی طلب")}</span><span className="val num">{rs(totals.bal)}</span><span className="faint" style={{ fontSize: 12 }}>{(list.data || []).filter((c) => c.balance > 0).length} {tr("customers owe", "گاہکوں پر واجب")}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Overdue", "واجب الادا")}</span><span className="val num" style={{ color: totals.od ? "var(--dg)" : undefined }}>{rs(totals.od)}</span><span className="faint" style={{ fontSize: 12 }}>{tr("past each customer's terms", "گاہک کی مدت سے زیادہ")}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Over credit limit", "حد سے زیادہ")}</span><span className="val num">{(list.data || []).filter((c) => c.balance > c.credit_limit).length}</span><span className="faint" style={{ fontSize: 12 }}>{tr("new udhaar needs manager approval", "نئے ادھار کے لیے منظوری")}</span></div>
      </div>
      <div className="g g-side" style={{ alignItems: "start" }}>
        <section className="card" style={{ overflow: "hidden", display: sel ? undefined : "block" }}>
          <div style={{ padding: 14, display: "flex", flexDirection: "column", gap: 10, borderBottom: "1px solid var(--bd)" }}>
            <label className="search" style={{ maxWidth: "none" }}><Icon name="search" style={{ color: "var(--mu)" }} />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Name or phone", "نام یا فون")} aria-label={tr("Search", "تلاش")} /></label>
            <div className="row scroll" style={{ gap: 6, overflowX: "auto" }}>
              {([["all", tr("All", "تمام")], ["due", tr("Owes", "واجب")], ["overdue", tr("Overdue", "زائد المدت")], ["over_limit", tr("Over limit", "حد سے زیادہ")]] as [Filter, string][]).map(([k, l]) =>
                <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)} style={{ height: 34 }}>{l}</button>)}
            </div>
          </div>
          <div className="scroll" style={{ maxHeight: "calc(100dvh - 330px)", minHeight: 300, overflowY: "auto", padding: 6 }}>
            {list.loading && !list.data && Array.from({ length: 6 }).map((_, i) => <div key={i} style={{ padding: 10 }}><Skeleton h={38} /></div>)}
            {list.data?.map((c) => (
              <button key={c.id} className="list-item" aria-current={sel === c.id} onClick={() => router.replace(`/khata?id=${c.id}`)}>
                <span className="avatar" style={{ background: c.overdue > 0 ? "var(--dgs)" : c.balance > 0 ? "var(--was)" : "var(--acs)", color: c.overdue > 0 ? "var(--dg)" : c.balance > 0 ? "var(--wa)" : "var(--ac)" }}>{(ur && c.name_ur ? c.name_ur : c.name_en).slice(0, 1)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ur && c.name_ur ? c.name_ur : c.name_en}</span>
                  <span className="muted" style={{ fontSize: 12 }}><span className="num">{c.phone}</span> · {kindLabel(c.kind, tr)}</span>
                </span>
                <span style={{ textAlign: "end" }}>
                  <span className="num" style={{ display: "block", fontWeight: 800, color: c.balance > 0 ? "var(--tx)" : "var(--fa)" }}>{rs(c.balance)}</span>
                  {c.overdue > 0 && <span className="badge b-dg" style={{ height: 20 }}><i />{tr("overdue", "زائد")}</span>}
                </span>
              </button>
            ))}
            {list.data?.length === 0 && <Empty title={tr("No customers", "کوئی گاہک نہیں")} icon="users" />}
          </div>
        </section>
        {sel ? <CustomerPanel id={sel} onChanged={list.reload} /> : <div className="card pad hide-sm"><Empty title={tr("Choose a customer", "گاہک منتخب کریں")} icon="khata" /></div>}
      </div>
      {adding && <CustomerForm onClose={() => setAdding(false)} onSaved={(c) => { setAdding(false); list.reload(); router.replace(`/khata?id=${c.id}`); }} />}
    </main>
  );
}

function kindLabel(k: string, tr: (a: string, b: string) => string) {
  return k === "painter" ? tr("Painter", "پینٹر") : k === "contractor" ? tr("Contractor", "ٹھیکیدار") : tr("Retail", "عام");
}

function CustomerPanel({ id, onChanged }: { id: number; onChanged: () => void }) {
  const { tr, lang, can } = useApp();
  const ur = lang === "ur";
  const c = useApi<any>(`customers/${id}`);
  const ledger = useApi<any[]>(`customers/${id}/ledger`);
  const shades = useApi<any[]>(`customers/${id}/shades`);
  const [tab, setTab] = useState<"ledger" | "shades">("ledger");
  const [pay, setPay] = useState(false);
  const [edit, setEdit] = useState(false);
  const d = c.data;
  if (c.error) return <ErrorBox error={c.error} onRetry={c.reload} />;
  if (!d) return <div className="card pad"><Skeleton h={240} /></div>;
  const reloadAll = () => { c.reload(); ledger.reload(); onChanged(); };
  const ageing: [string, string, string, string][] = [["0_30", "0–30", "0–30", "var(--c1)"], ["31_60", "31–60", "31–60", "var(--c2)"], ["61_90", "61–90", "61–90", "var(--c4)"], ["90_plus", "90+", "90+", "var(--dg)"]];
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 18, minWidth: 0 }}>
      <div className="card pad" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
          <span className="avatar" style={{ width: 52, height: 52, fontSize: 20, background: "var(--acs)", color: "var(--ac)" }}>{(ur && d.name_ur ? d.name_ur : d.name_en).slice(0, 1)}</span>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="h2" style={{ fontSize: 20 }}>{ur && d.name_ur ? d.name_ur : d.name_en}</div>
            <div className="muted" style={{ fontSize: 13 }}>{!ur && d.name_ur && <span className="ur">{d.name_ur} · </span>}<span className="num">{d.phone}</span> · {kindLabel(d.kind, tr)} · {tr("terms", "مدت")} <span className="num">{d.payment_terms_days}</span> {tr("days", "دن")}</div>
            {d.address && <div className="faint" style={{ fontSize: 12.5 }}>{d.address}</div>}
          </div>
          <div className="row" style={{ flexWrap: "wrap" }}>
            {can("customers_edit") && <button className="btn sm" onClick={() => setEdit(true)}><Icon name="edit" size={15} />{tr("Edit", "ترمیم")}</button>}
            <button className="btn sm" onClick={() => openFile(`customers/${id}/statement.pdf?lang=${ur ? "ur" : "en"}`)}><Icon name="file" size={15} />{tr("Statement PDF", "اسٹیٹمنٹ PDF")}</button>
            <ExportMenu path={`customers/${id}/ledger`} />
            {can("receive_payment") && <button className="btn pri" onClick={() => setPay(true)}><Icon name="cash" size={16} />{tr("Receive payment", "رقم وصول کریں")}</button>}
          </div>
        </div>
        <div className="g g4 kpis-sm" style={{ gap: 12 }}>
          <Stat label={tr("Balance due", "واجب الادا")} value={rs(d.balance, { decimals: true })} color={d.balance > 0 ? "var(--wa)" : "var(--ok)"} />
          <Stat label={tr("Overdue", "زائد المدت")} value={rs(d.overdue)} color={d.overdue > 0 ? "var(--dg)" : undefined} />
          <div style={{ padding: 14, borderRadius: 14, background: "var(--sf2)" }}>
            <div className="lbl muted" style={{ fontSize: 12, fontWeight: 700 }}>{tr("Credit limit", "ادھار حد")}</div>
            <div className="num" style={{ fontWeight: 800, fontSize: 17 }}>{rs(d.credit_limit)}</div>
            <Meter value={Math.max(0, d.balance)} max={d.credit_limit} color={d.balance > d.credit_limit ? "var(--dg)" : "var(--wa)"} h={6} />
          </div>
          <Stat label={tr("Last payment", "آخری وصولی")} value={d.last_payment ? rs(d.last_payment.amount) : "—"} sub={d.last_payment ? `${date(d.last_payment.date)} · ${methodLabel(d.last_payment.method, ur)}` : tr("none yet", "ابھی نہیں")} />
        </div>
        <div>
          <div className="row" style={{ marginBottom: 8 }}><span className="field">{tr("Ageing (days since invoice)", "مدت (انوائس سے دن)")}</span></div>
          <div style={{ display: "flex", height: 10, borderRadius: 99, overflow: "hidden", gap: 2, background: "var(--sf3)" }}>
            {d.balance > 0 && ageing.map((a) => <span key={a[0]} style={{ width: `${(num(d.ageing[a[0]]) / Math.max(1, d.balance)) * 100}%`, background: a[3] }} />)}
          </div>
          <div className="legend" style={{ marginTop: 8 }}>{ageing.map((a) => <span key={a[0]}><i style={{ background: a[3] }} />{tr(a[1], a[2])} <b className="num" style={{ color: "var(--tx)" }}>{rs(d.ageing[a[0]])}</b></span>)}</div>
        </div>
      </div>
      <section className="card" style={{ overflow: "hidden" }}>
        <div style={{ padding: "0 18px" }}><Tabs value={tab} onChange={setTab} options={[["ledger", tr("Khata ledger", "کھاتہ لیجر")], ["shades", tr("Shade history", "شیڈ ہسٹری"), shades.data?.length]]} /></div>
        {tab === "ledger" && <div className="tw"><table className="t">
          <thead><tr><th>{tr("Date", "تاریخ")}</th><th>{tr("Ref", "حوالہ")}</th><th className="hide-sm">{tr("Details", "تفصیل")}</th><th className="e">{tr("Debit (sale)", "نام (فروخت)")}</th><th className="e">{tr("Credit (paid)", "جمع (ادائیگی)")}</th><th className="e">{tr("Balance", "بیلنس")}</th></tr></thead>
          <tbody>
            {ledger.data?.slice().reverse().map((r) => (
              <tr key={r.id}><td className="num">{date(r.date)}</td><td className="num">{r.source_no || r.entry}</td><td className="hide-sm muted" style={{ maxWidth: 280 }}>{r.memo}</td>
                <td className="num e">{r.debit ? rs(r.debit, { decimals: true }) : ""}</td><td className="num e" style={{ color: "var(--ok)" }}>{r.credit ? rs(r.credit, { decimals: true }) : ""}</td>
                <td className="num e" style={{ fontWeight: 700 }}>{rs(r.balance, { decimals: true })}</td></tr>
            ))}
          </tbody>
        </table>{ledger.data?.length === 0 && <Empty title={tr("No khata entries", "کوئی اندراج نہیں")} icon="khata" />}</div>}
        {tab === "shades" && <div style={{ padding: 16 }} className="g g3">
          {shades.data?.map((s, i) => (
            <div key={i} className="row" style={{ padding: 12, borderRadius: 14, border: "1px solid var(--bd)", alignItems: "flex-start" }}>
              <Swatch hex={s.swatch} size={38} radius={10} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>{ur ? s.shade_ur || s.shade_en : s.shade_en}</div>
                <div className="muted" style={{ fontSize: 12 }}>{ur ? s.product_ur : s.product_en}</div>
                <div className="faint num" style={{ fontSize: 11.5 }}>{date(s.last_date)} · {s.invoice}{s.recipe && ` · ${s.recipe}`}</div>
                {s.tinted && <Badge cls="b-ac">{tr("Tinted", "ٹنٹ")}</Badge>}
              </div>
            </div>
          ))}
          {shades.data?.length === 0 && <div className="muted">{tr("No shade purchases recorded yet.", "ابھی کوئی شیڈ خریداری نہیں۔")}</div>}
        </div>}
      </section>
      {pay && <PaymentDialog c={d} onClose={() => setPay(false)} onDone={() => { setPay(false); reloadAll(); }} />}
      {edit && <CustomerForm c={d} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); reloadAll(); }} />}
    </section>
  );
}

function Stat({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div style={{ padding: 14, borderRadius: 14, background: "var(--sf2)" }}>
      <div className="muted" style={{ fontSize: 12, fontWeight: 700 }}>{label}</div>
      <div className="num" style={{ fontWeight: 800, fontSize: 17, color }}>{value}</div>
      {sub && <div className="faint" style={{ fontSize: 11.5 }}>{sub}</div>}
    </div>
  );
}

function PaymentDialog({ c, onClose, onDone }: { c: any; onClose: () => void; onDone: () => void }) {
  const { tr, lang, toast } = useApp();
  const onErr = useErr();
  const [ref] = useState(() => newRef("rcpt"));
  const [amount, setAmount] = useState(c.balance > 0 ? String(c.balance) : "");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const after = num(c.balance) - num(amount);
  const submit = async () => {
    setBusy(true);
    try {
      const r: any = await api("receipts", { body: { client_ref: ref, customer: c.id, amount, method, reference, note } });
      toast(`${r.number} · ${rs(r.amount)} ${tr("received", "وصول")}`, "ok");
      onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={tr("Receive khata payment", "کھاتہ کی رقم وصول کریں")} sub={lang === "ur" && c.name_ur ? c.name_ur : c.name_en} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={num(amount) <= 0 || busy} onClick={submit}>{tr("Save receipt", "رسید محفوظ کریں")}</button></>}>
      <div className="row" style={{ justifyContent: "space-between", padding: 12, borderRadius: 12, background: "var(--sf2)" }}><span className="muted">{tr("Current balance", "موجودہ بیلنس")}</span><span className="num" style={{ fontWeight: 800 }}>{rs(c.balance, { decimals: true })}</span></div>
      <Field label={tr("Amount received", "وصول شدہ رقم")}><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
      <Field label={tr("Method", "طریقہ")}><MethodSelect value={method} onChange={setMethod} /></Field>
      {method !== "cash" && <Field label={tr("Reference / transaction ID", "حوالہ / ٹرانزیکشن آئی ڈی")}><input className="input num" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>}
      <Field label={tr("Note", "نوٹ")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="row" style={{ justifyContent: "space-between" }}><span className="muted">{tr("Balance after", "بعد میں بیلنس")}</span><span className="num" style={{ fontWeight: 800, color: after < 0 ? "var(--in)" : undefined }}>{rs(after, { decimals: true })}{after < 0 && ` (${tr("advance", "ایڈوانس")})`}</span></div>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Recorded as Dr cash/bank, Cr receivable. It is not counted as a sale.", "نقد/بینک میں نام، وصولی میں جمع۔ یہ فروخت میں شمار نہیں ہوتا۔")}</div>
    </Modal>
  );
}

function CustomerForm({ c, onClose, onSaved }: { c?: any; onClose: () => void; onSaved: (c: any) => void }) {
  const { tr, can } = useApp();
  const onErr = useErr();
  const [f, setF] = useState({ name_en: c?.name_en || "", name_ur: c?.name_ur || "", phone: c?.phone || "", address: c?.address || "", kind: c?.kind || "retail",
    price_tier: c?.price_tier || "retail", credit_limit: String(c?.credit_limit ?? 0), payment_terms_days: String(c?.payment_terms_days ?? 30), notes: c?.notes || "", opening_balance: "" });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setF({ ...f, [k]: v });
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { ...f };
      if (c) { delete body.opening_balance; if (!can("credit_override")) delete body.credit_limit; }
      const r = await api(c ? `customers/${c.id}` : "customers", { method: c ? "PATCH" : "POST", body });
      onSaved(r);
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={c ? tr("Edit customer", "گاہک میں ترمیم") : tr("New customer", "نیا گاہک")} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!f.name_en.trim() || busy} onClick={save}>{tr("Save", "محفوظ کریں")}</button></>}>
      <div className="g g2">
        <Field label={tr("Name (English)", "نام (انگریزی)")}><input className="input" value={f.name_en} onChange={(e) => set("name_en", e.target.value)} autoFocus /></Field>
        <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => set("name_ur", e.target.value)} /></Field>
        <Field label={tr("Phone", "فون")}><input className="input num" dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></Field>
        <Field label={tr("Type", "قسم")}>
          <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value, price_tier: e.target.value })}>
            <option value="retail">{tr("Retail", "عام")}</option><option value="painter">{tr("Painter", "پینٹر")}</option><option value="contractor">{tr("Contractor", "ٹھیکیدار")}</option>
          </select>
        </Field>
        <Field label={tr("Price list", "قیمت فہرست")}>
          <select className="input" value={f.price_tier} onChange={(e) => set("price_tier", e.target.value)}>
            <option value="retail">{tr("Retail price", "ریٹیل")}</option><option value="painter">{tr("Painter rate", "پینٹر ریٹ")}</option><option value="contractor">{tr("Contractor rate", "ٹھیکیدار ریٹ")}</option>
          </select>
        </Field>
        <Field label={tr("Payment terms (days)", "ادائیگی مدت (دن)")}><input className="input num" inputMode="numeric" value={f.payment_terms_days} onChange={(e) => set("payment_terms_days", e.target.value.replace(/\D/g, ""))} /></Field>
        <Field label={tr("Credit limit", "ادھار حد")} hint={c && !can("credit_override") ? tr("Only a manager can change this.", "صرف مینیجر تبدیل کر سکتا ہے۔") : undefined}>
          <input className="input num" inputMode="decimal" disabled={!!c && !can("credit_override")} value={f.credit_limit} onChange={(e) => set("credit_limit", e.target.value.replace(/[^\d.]/g, ""))} /></Field>
        {!c && can("journals") && <Field label={tr("Opening balance (old khata)", "ابتدائی بیلنس (پرانا کھاتہ)")} hint={tr("Posted against opening-balance equity.", "ابتدائی ایکوئٹی کے مقابل درج ہوتا ہے۔")}><MoneyInput value={f.opening_balance} onChange={(v) => set("opening_balance", v)} /></Field>}
      </div>
      <Field label={tr("Address", "پتہ")}><input className="input" value={f.address} onChange={(e) => set("address", e.target.value)} /></Field>
      <Field label={tr("Notes", "نوٹس")}><textarea className="input" value={f.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
    </Modal>
  );
}

