"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Field, MoneyInput, Pager, SkuSearch, skuLabel, useSkus } from "@/components/pickers";
import { Badge, Confirm, Empty, ErrorBox, Modal, PageHead, Skeleton, Swatch, useDebounced } from "@/components/ui";
import { api, ApiError, newRef, openFile } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, qty as fq, rs } from "@/lib/fmt";

const ST: Record<string, [string, string, string]> = {
  draft: ["b-mu", "Draft", "مسودہ"], sent: ["b-in", "Sent", "بھیجا"], accepted: ["b-ok", "Accepted", "منظور"], converted: ["b-ac", "Converted", "انوائس بنا"],
  expired: ["b-wa", "Expired", "میعاد ختم"], cancelled: ["b-dg", "Cancelled", "منسوخ"],
};

export default function Quotations() {
  const { tr } = useApp();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useApi<any>(`quotations?search=${encodeURIComponent(dq)}&status=${status}&page=${page}`);
  const [editing, setEditing] = useState<any | null>(null);
  const [view, setView] = useState<number | null>(null);
  return (
    <main className="content">
      <PageHead title={tr("Quotations", "کوٹیشن")} sub={tr("Estimates for painters, contractors and site jobs. Convert to an invoice when the customer confirms.", "پینٹر، ٹھیکیدار اور سائٹ کے لیے تخمینہ۔ گاہک کی تصدیق پر انوائس بنائیں۔")}>
        <button className="btn pri" onClick={() => setEditing({})}><Icon name="plus" size={16} />{tr("New quotation", "نیا کوٹیشن")}</button>
      </PageHead>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 14 }}>
        <label className="search" style={{ background: "var(--sf)", flex: "1 1 260px" }}><Icon name="search" style={{ color: "var(--mu)" }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={tr("Number, customer or site", "نمبر، گاہک یا سائٹ")} aria-label={tr("Search", "تلاش")} /></label>
        <div className="row scroll" style={{ gap: 6, overflowX: "auto" }}>
          {["", "draft", "sent", "accepted", "converted", "expired"].map((s) => (
            <button key={s} className="chip" aria-pressed={status === s} onClick={() => { setStatus(s); setPage(1); }} style={{ height: 36 }}>{s ? tr(ST[s][1], ST[s][2]) : tr("All", "تمام")}</button>
          ))}
        </div>
      </div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Quotation", "کوٹیشن")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Customer / site", "گاہک / سائٹ")}</th><th className="hide-sm">{tr("Valid until", "تک کارآمد")}</th><th>{tr("Status", "حیثیت")}</th><th className="e">{tr("Total", "کل")}</th></tr></thead>
          <tbody>
            {list.loading && !list.data && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={6}><Skeleton h={16} /></td></tr>)}
            {list.data?.results.map((x: any) => (
              <tr key={x.id} className="clickrow" tabIndex={0} onClick={() => setView(x.id)} onKeyDown={(e) => e.key === "Enter" && setView(x.id)}>
                <th scope="row" className="num">{x.number}</th><td className="num">{date(x.date)}</td>
                <td><div style={{ fontWeight: 600 }}>{x.customer_name || tr("(no name)", "(بغیر نام)")}</div>{x.site && <div className="faint" style={{ fontSize: 12 }}>{x.site}</div>}</td>
                <td className="num hide-sm">{date(x.valid_until)}</td>
                <td><Badge cls={ST[x.status]?.[0] || "b-mu"}>{tr(ST[x.status]?.[1] || x.status, ST[x.status]?.[2] || x.status)}</Badge>{x.sale && <span className="num faint" style={{ fontSize: 11.5 }}> → {x.sale}</span>}</td>
                <td className="num e" style={{ fontWeight: 700 }}>{rs(x.total)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {list.data?.count === 0 && <Empty title={tr("No quotations", "کوئی کوٹیشن نہیں")} icon="quotations" />}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </section>
      {view !== null && <QuoteView id={view} onClose={() => setView(null)} onEdit={(d) => { setView(null); setEditing(d); }} onChanged={list.reload} />}
      {editing && <QuoteEditor q={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={(d) => { setEditing(null); list.reload(); setView(d.id); }} />}
    </main>
  );
}

function QuoteView({ id, onClose, onEdit, onChanged }: { id: number; onClose: () => void; onEdit: (q: any) => void; onChanged: () => void }) {
  const { tr, lang, toast, can, withApproval } = useApp();
  const onErr = useErr();
  const router = useRouter();
  const ur = lang === "ur";
  const { data: q, reload } = useApi<any>(`quotations/${id}`);
  const [convert, setConvert] = useState(false);
  const [confirmExpired, setConfirmExpired] = useState(false);
  const [method, setMethod] = useState("cash");
  const [paid, setPaid] = useState("");
  const [ref] = useState(() => newRef("qconv"));
  const setStatus = async (s: string) => {
    try { await api(`quotations/${id}/status`, { body: { status: s } }); reload(); onChanged(); } catch (e) { onErr(e); }
  };
  const doConvert = async (ignore_expiry = false) => {
    try {
      const body: any = { client_ref: ref, ignore_expiry, payments: method === "udhaar" ? [] : [{ method, amount: paid === "" ? q.total : paid }] };
      const s: any = await withApproval((approval) => api(`quotations/${id}/convert`, { body: { ...body, approval } }));
      toast(`${tr("Invoice", "انوائس")} ${s.number} ${tr("created", "بن گیا")}`, "ok");
      onChanged();
      router.push(`/sales?id=${s.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "expired") { setConfirmExpired(true); return; }
      onErr(e);
    }
  };
  const editable = q && !["converted", "cancelled"].includes(q.status);
  return (
    <Modal wide title={q ? `${tr("Quotation", "کوٹیشن")} ${q.number}` : "…"} sub={q ? `${date(q.date)} · ${tr("valid until", "تک کارآمد")} ${date(q.valid_until)} · ${q.user}` : ""} onClose={onClose}
      footer={q && <>
        <button className="btn" onClick={() => openFile(`quotations/${id}/pdf?lang=${ur ? "ur" : "en"}`)}><Icon name="file" size={16} />PDF</button>
        {editable && <button className="btn" onClick={() => onEdit(q)}><Icon name="edit" size={16} />{tr("Edit", "ترمیم")}</button>}
        {q.status === "draft" && <button className="btn" onClick={() => setStatus("sent")}>{tr("Mark sent", "بھیجا گیا")}</button>}
        {["draft", "sent"].includes(q.status) && <button className="btn" onClick={() => setStatus("accepted")}>{tr("Mark accepted", "منظور شدہ")}</button>}
        {editable && <button className="btn" style={{ color: "var(--dg)" }} onClick={() => setStatus("cancelled")}>{tr("Cancel quote", "منسوخ")}</button>}
        {editable && can("sell") && <button className="btn pri" onClick={() => setConvert(true)}><Icon name="billing" size={16} />{tr("Convert to invoice", "انوائس بنائیں")}</button>}
      </>}>
      {!q && <Skeleton h={200} />}
      {q && <>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Badge cls={ST[q.status]?.[0]}>{tr(ST[q.status]?.[1], ST[q.status]?.[2])}</Badge>
          <span className="badge b-mu"><Icon name="user" size={13} />{q.customer_name || "—"} <span className="num">{q.customer_phone}</span></span>
          {q.site && <span className="badge b-mu"><Icon name="store" size={13} />{q.site}</span>}
          {q.sale && <span className="badge b-ac num">→ {q.sale}</span>}
        </div>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Rate", "ریٹ")}</th><th className="e">{tr("Disc.", "رعایت")}</th><th className="e">{tr("Amount", "رقم")}</th></tr></thead>
          <tbody>{q.lines.map((l: any) => (
            <tr key={l.id}><td><div className="row" style={{ gap: 8 }}><Swatch hex={l.swatch} size={18} /><span><span style={{ fontWeight: 600 }}>{ur ? l.name_ur : l.name_en}</span> <span className="num faint" style={{ fontSize: 11.5 }}>{l.code}</span></span></div></td>
              <td className="num e">{fq(l.qty)}</td><td className="num e">{rs(l.unit_price)}</td><td className="num e">{l.discount ? rs(l.discount) : "—"}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(l.line_total)}</td></tr>
          ))}</tbody>
        </table></div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 4, maxWidth: 320, marginInlineStart: "auto", fontSize: 13.5 }}>
          <span className="muted">{tr("Subtotal", "ذیلی کل")}</span><span className="num">{rs(q.subtotal)}</span>
          <span className="muted">{tr("Discount", "رعایت")}</span><span className="num">−{rs(q.discount_total)}</span>
          <span className="muted">{tr("Tax", "ٹیکس")}</span><span className="num">{rs(q.tax_total, { decimals: true })}</span>
          <span style={{ fontWeight: 800 }}>{tr("Total", "کل")}</span><span className="num" style={{ fontWeight: 800, fontSize: 18 }}>{rs(q.total, { decimals: true })}</span>
        </div>
        {q.note && <div className="muted" style={{ fontSize: 13 }}>{q.note}</div>}
      </>}
      {convert && q && (
        <Modal title={tr("Convert to invoice", "انوائس میں تبدیل کریں")} sub={tr("Quoted prices are kept. Stock is checked now.", "کوٹیشن کی قیمتیں برقرار رہیں گی۔ اسٹاک ابھی چیک ہوگا۔")} onClose={() => setConvert(false)}
          footer={<><button className="btn" onClick={() => setConvert(false)}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" onClick={() => doConvert(false)}>{tr("Create invoice", "انوائس بنائیں")} · <span className="num">{rs(q.total)}</span></button></>}>
          <Field label={tr("Payment", "ادائیگی")}>
            <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="cash">{tr("Cash", "نقد")}</option><option value="bank">{tr("Bank", "بینک")}</option><option value="card">{tr("Card", "کارڈ")}</option>
              <option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option>{q.customer && <option value="udhaar">{tr("Full udhaar (khata)", "مکمل ادھار")}</option>}
            </select>
          </Field>
          {method !== "udhaar" && <Field label={tr("Amount paid now", "ابھی ادا شدہ رقم")} hint={q.customer ? tr("Any unpaid part goes to the customer's khata.", "باقی رقم گاہک کے کھاتے میں جائے گی۔") : tr("Walk-in quotes must be paid in full.", "بغیر کھاتہ گاہک کو مکمل ادائیگی کرنی ہوگی۔")}>
            <MoneyInput value={paid === "" ? String(q.total) : paid} onChange={setPaid} /></Field>}
        </Modal>
      )}
      {confirmExpired && <Confirm title={tr("Quotation expired", "کوٹیشن کی میعاد ختم")} body={tr("Prices may have changed since this quote. Convert at the quoted prices anyway?", "کوٹیشن کے بعد قیمتیں بدل سکتی ہیں۔ کیا پرانی قیمتوں پر ہی انوائس بنائیں؟")}
        yes={tr("Convert anyway", "پھر بھی بنائیں")} onNo={() => setConfirmExpired(false)} onYes={() => { setConfirmExpired(false); doConvert(true); }} />}
    </Modal>
  );
}

type QL = { sku: number; qty: string; discount: string; unit_price?: string };

function QuoteEditor({ q, onClose, onSaved }: { q: any | null; onClose: () => void; onSaved: (q: any) => void }) {
  const { tr, lang, can, settings } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const skus = useSkus();
  const custs = useApi<any[]>("customers");
  const [customer, setCustomer] = useState<number | "">(q?.customer || "");
  const [name, setName] = useState(q?.customer && !q.customer ? "" : q?.customer_name || "");
  const [phone, setPhone] = useState(q?.customer_phone || "");
  const [site, setSite] = useState(q?.site || "");
  const [note, setNote] = useState(q?.note || "");
  const [days, setDays] = useState("15");
  const [lines, setLines] = useState<QL[]>(q?.lines?.map((l: any) => ({ sku: l.sku, qty: String(l.qty), discount: String(l.discount || ""), unit_price: String(l.unit_price) })) || []);
  const [busy, setBusy] = useState(false);
  const byId = new Map((skus.data || []).map((s: any) => [s.id, s]));
  const cust = (custs.data || []).find((c) => c.id === customer);
  const tier = cust?.price_tier || "retail";
  const price = (s: any) => tier === "painter" && s.painter_price ? s.painter_price : tier === "contractor" && s.contractor_price ? s.contractor_price : s.price;
  const rows = lines.map((l) => { const s: any = byId.get(l.sku); const unit = l.unit_price && can("edit_catalog") ? num(l.unit_price) : s ? num(price(s)) : 0; return { ...l, s, unit, total: unit * num(l.qty) - num(l.discount) }; });
  const sub = rows.reduce((a, r) => a + r.total, 0);
  const tax = (sub * num(settings?.tax_rate)) / 100;
  const add = (s: any) => setLines((ls) => ls.some((l) => l.sku === s.id) ? ls.map((l) => (l.sku === s.id ? { ...l, qty: String(num(l.qty) + 1) } : l)) : [...ls, { sku: s.id, qty: "1", discount: "" }]);
  const upd = (i: number, p: Partial<QL>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const save = async () => {
    setBusy(true);
    try {
      const body = { customer: customer || null, customer_name: name, customer_phone: phone, site, note, valid_days: days,
        lines: lines.map((l) => ({ sku: l.sku, qty: l.qty, discount: l.discount || 0, ...(l.unit_price && can("edit_catalog") ? { unit_price: l.unit_price } : {}) })) };
      const r = await api(q ? `quotations/${q.id}` : "quotations", { method: q ? "PUT" : "POST", body });
      onSaved(r);
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={q ? `${tr("Edit", "ترمیم")} ${q.number}` : tr("New quotation", "نیا کوٹیشن")} onClose={onClose}
      footer={<><span className="num" style={{ marginInlineEnd: "auto", fontWeight: 800, fontSize: 17 }}>{rs(sub + tax, { decimals: true })}</span>
        <button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!lines.length || busy || lines.some((l) => num(l.qty) <= 0)} onClick={save}>{tr("Save quotation", "کوٹیشن محفوظ کریں")}</button></>}>
      <div className="g g2">
        <Field label={tr("Customer (khata)", "گاہک (کھاتہ)")}>
          <select className="input" value={customer} onChange={(e) => setCustomer(e.target.value ? +e.target.value : "")}>
            <option value="">{tr("— Not a khata customer —", "— کھاتہ گاہک نہیں —")}</option>
            {custs.data?.map((c) => <option key={c.id} value={c.id}>{ur && c.name_ur ? c.name_ur : c.name_en} · {c.phone}</option>)}
          </select>
        </Field>
        {!customer ? <>
          <Field label={tr("Name", "نام")}><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={tr("Phone", "فون")}><input className="input num" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        </> : <Field label={tr("Price list", "قیمت فہرست")}><input className="input" disabled value={tier} /></Field>}
        <Field label={tr("Site / project", "سائٹ / پروجیکٹ")}><input className="input" value={site} onChange={(e) => setSite(e.target.value)} placeholder={tr("e.g. House 12, DHA Phase 6", "مثلاً مکان 12")} /></Field>
        <Field label={tr("Valid for (days)", "کارآمد (دن)")}><input className="input num" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} /></Field>
      </div>
      {skus.data && <SkuSearch skus={skus.data.filter((s: any) => s.kind !== "mixed")} onPick={add} />}
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Rate", "ریٹ")}</th><th className="e">{tr("Discount", "رعایت")}</th><th className="e">{tr("Amount", "رقم")}</th><th /></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.sku}>
            <td><div style={{ fontWeight: 600 }}>{r.s ? skuLabel(r.s, ur) : r.sku}</div><div className="num faint" style={{ fontSize: 11.5 }}>{r.s?.sku}</div></td>
            <td className="e"><input className="input num" style={{ width: 76, height: 36, textAlign: "end" }} inputMode="decimal" value={r.qty} onChange={(e) => upd(i, { qty: e.target.value.replace(/[^\d.]/g, "") })} /></td>
            <td className="e">{can("edit_catalog") ? <input className="input num" style={{ width: 100, height: 36, textAlign: "end" }} inputMode="decimal" value={r.unit_price ?? String(r.unit)} onChange={(e) => upd(i, { unit_price: e.target.value.replace(/[^\d.]/g, "") })} /> : <span className="num">{rs(r.unit)}</span>}</td>
            <td className="e"><input className="input num" style={{ width: 90, height: 36, textAlign: "end" }} inputMode="decimal" value={r.discount} onChange={(e) => upd(i, { discount: e.target.value.replace(/[^\d.]/g, "") })} /></td>
            <td className="num e" style={{ fontWeight: 700 }}>{rs(r.total)}</td>
            <td><button className="btn sm icon ghost" aria-label={tr("Remove", "ہٹائیں")} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Icon name="x" size={15} /></button></td>
          </tr>
        ))}</tbody>
      </table></div>
      {!lines.length && <div className="muted" style={{ textAlign: "center", padding: 16 }}>{tr("Search above to add products.", "اوپر تلاش کر کے پروڈکٹس شامل کریں۔")}</div>}
      <Field label={tr("Note for customer", "گاہک کے لیے نوٹ")}><textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Quotations do not reserve stock and do not post to the books.", "کوٹیشن اسٹاک محفوظ نہیں کرتا اور کھاتوں میں درج نہیں ہوتا۔")}</div>
    </Modal>
  );
}

