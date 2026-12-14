"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { DateRange, ExportMenu, Field, MoneyInput, Pager } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Modal, PageHead, Skeleton, StatusBadge, Tabs, methodLabel, useDebounced } from "@/components/ui";
import { api, newRef, openFile } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, isoDaysAgo, num, qty as fq, rs, time, todayISO } from "@/lib/fmt";

export default function Page() {
  return <Suspense><Sales /></Suspense>;
}

function Sales() {
  const { tr, can } = useApp();
  const sp = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<"invoices" | "returns" | "shift">(sp.get("tab") === "shift" ? "shift" : sp.get("tab") === "returns" ? "returns" : "invoices");
  const openId = sp.get("id");
  return (
    <main className="content">
      <PageHead title={tr("Invoices & returns", "انوائس اور واپسی")} sub={tr("Posted invoices are never edited. Corrections are made with a credit note (return).", "پوسٹ شدہ انوائس میں ترمیم نہیں ہوتی۔ درستگی کریڈٹ نوٹ (واپسی) سے ہوتی ہے۔")} />
      <Tabs value={tab} onChange={setTab} options={[["invoices", tr("Invoices", "انوائس")], ["returns", tr("Returns (credit notes)", "واپسی (کریڈٹ نوٹ)")], ["shift", tr("Shift & day close", "شفٹ اور دن کا اختتام")]]} />
      <div style={{ marginTop: 18 }}>
        {tab === "invoices" && <Invoices onOpen={(id) => router.push(`/sales?id=${id}`)} />}
        {tab === "returns" && <Returns onOpen={(id) => router.push(`/sales?id=${id}`)} />}
        {tab === "shift" && <ShiftClose />}
      </div>
      {openId && <SaleDetail id={+openId} onClose={() => router.push("/sales")} canReturn={can("refund") || can("sell")} />}
    </main>
  );
}

function Invoices({ onOpen }: { onOpen: (id: number) => void }) {
  const { tr, can } = useApp();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [from, setFrom] = useState(isoDaysAgo(30));
  const [to, setTo] = useState(todayISO());
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [dq, from, to, status]);
  const qs = `search=${encodeURIComponent(dq)}&from=${from}&to=${to}&status=${status}`;
  const { data, error, loading, reload } = useApi<any>(`sales?${qs}&page=${page}`);
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 14 }}>
        <label className="search" style={{ background: "var(--sf)", flex: "1 1 260px" }}>
          <Icon name="search" style={{ color: "var(--mu)" }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Invoice no., customer or phone", "انوائس نمبر، گاہک یا فون")} aria-label={tr("Search", "تلاش")} />
        </label>
        <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />
        <select className="input" style={{ width: 170, height: 40 }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr("Status", "حیثیت")}>
          <option value="">{tr("All invoices", "تمام انوائس")}</option>
          <option value="credit">{tr("With udhaar", "ادھار والے")}</option>
        </select>
        {can("reports") && <ExportMenu path={`sales?${qs}`} />}
      </div>
      <ErrorBox error={error} onRetry={reload} />
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw">
          <table className="t">
            <thead><tr><th>{tr("Invoice", "انوائس")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Customer", "گاہک")}</th><th className="hide-sm">{tr("Cashier", "کیشیئر")}</th><th>{tr("Status", "حیثیت")}</th><th className="e">{tr("Total", "کل")}</th><th className="e hide-sm">{tr("Udhaar", "ادھار")}</th></tr></thead>
            <tbody>
              {loading && !data && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={7}><Skeleton h={16} /></td></tr>)}
              {data?.results.map((s: any) => (
                <tr key={s.id} className="clickrow" tabIndex={0} onClick={() => onOpen(s.id)} onKeyDown={(e) => e.key === "Enter" && onOpen(s.id)}>
                  <th scope="row" className="num">{s.number}</th>
                  <td className="num">{date(s.date, true)}</td>
                  <td>{s.customer_name}{s.customer_phone && <div className="num faint" style={{ fontSize: 11.5 }}>{s.customer_phone}</div>}</td>
                  <td className="hide-sm">{s.cashier}</td>
                  <td><StatusBadge s={s.status} /></td>
                  <td className="num e" style={{ fontWeight: 700 }}>{rs(s.total, { decimals: true })}</td>
                  <td className="num e hide-sm" style={{ color: s.credit_amount ? "var(--wa)" : "var(--fa)" }}>{s.credit_amount ? rs(s.credit_amount) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && data.count === 0 && <Empty title={tr("No invoices found", "کوئی انوائس نہیں ملا")} sub={tr("Change the dates or search.", "تاریخ یا تلاش تبدیل کریں۔")} icon="billing" />}
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
    </>
  );
}

function Returns({ onOpen }: { onOpen: (id: number) => void }) {
  const { tr, lang } = useApp();
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<any>(`returns?page=${page}`);
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <ErrorBox error={error} onRetry={reload} />
      <div className="tw">
        <table className="t">
          <thead><tr><th>{tr("Credit note", "کریڈٹ نوٹ")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Invoice", "انوائس")}</th><th>{tr("Customer", "گاہک")}</th><th className="hide-sm">{tr("Reason", "وجہ")}</th><th>{tr("Refund", "ریفنڈ")}</th><th className="e">{tr("Amount", "رقم")}</th></tr></thead>
          <tbody>
            {data?.results.map((r: any) => (
              <tr key={r.id} className="clickrow" onClick={() => onOpen(r.sale_id)}>
                <th scope="row" className="num">{r.number}</th><td className="num">{date(r.date, true)}</td><td className="num">{r.sale}</td><td>{r.customer}</td>
                <td className="hide-sm muted">{r.reason}</td><td>{methodLabel(r.refund_method, lang === "ur")}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(r.total, { decimals: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && data.count === 0 && <Empty title={tr("No returns yet", "ابھی کوئی واپسی نہیں")} icon="return" />}
      {data && <Pager page={page} count={data.count} onPage={setPage} />}
    </section>
  );
}

function SaleDetail({ id, onClose, canReturn }: { id: number; onClose: () => void; canReturn: boolean }) {
  const { tr, lang, settings } = useApp();
  const ur = lang === "ur";
  const { data: s, error, reload } = useApi<any>(`sales/${id}`);
  const [ret, setRet] = useState(false);
  const print = (w: string) => window.open(`/print/receipt/${id}?w=${w}&lang=${settings?.receipt_language || "bi"}`, "_blank", "noopener,width=420,height=700");
  return (
    <Modal wide title={s ? `${tr("Invoice", "انوائس")} ${s.number}` : tr("Invoice", "انوائس")} sub={s ? `${date(s.date, true)} · ${s.cashier}` : ""} onClose={onClose}
      footer={s && <>
        <button className="btn" onClick={() => print("80")}><Icon name="print" size={16} />80 mm</button>
        <button className="btn" onClick={() => print("58")}>58 mm</button>
        <button className="btn" onClick={() => openFile(`sales/${id}/pdf?lang=${ur ? "ur" : "en"}`)}><Icon name="file" size={16} />A4 PDF</button>
        {canReturn && s.status !== "returned" && <button className="btn pri" onClick={() => setRet(true)}><Icon name="return" size={16} />{tr("Return items", "آئٹمز واپس")}</button>}
      </>}>
      <ErrorBox error={error} />
      {!s && !error && <Skeleton h={200} />}
      {s && (
        <>
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
            <StatusBadge s={s.status} />
            <span className="badge b-mu"><Icon name="user" size={13} />{s.customer_name}{s.customer_phone && <span className="num">· {s.customer_phone}</span>}</span>
            {s.quotation && <span className="badge b-in">{tr("From quotation", "کوٹیشن سے")} <span className="num">{s.quotation}</span></span>}
            {s.journal && <span className="badge b-mu num">{s.journal}</span>}
          </div>
          <div className="tw">
            <table className="t">
              <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Rate", "ریٹ")}</th><th className="e">{tr("Disc.", "رعایت")}</th><th className="e">{tr("Amount", "رقم")}</th>{s.lines.some((l: any) => l.returned_qty) && <th className="e">{tr("Returned", "واپس")}</th>}</tr></thead>
              <tbody>
                {s.lines.map((l: any) => (
                  <tr key={l.id}>
                    <td><div style={{ fontWeight: 600 }}>{ur ? l.name_ur : l.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{l.code}{l.mix_job && ` · ${l.mix_job}`}</div></td>
                    <td className="num e">{fq(l.qty)}</td><td className="num e">{rs(l.unit_price, { decimals: true })}</td><td className="num e">{l.discount ? rs(l.discount) : "—"}</td>
                    <td className="num e" style={{ fontWeight: 700 }}>{rs(l.line_total, { decimals: true })}</td>
                    {s.lines.some((x: any) => x.returned_qty) && <td className="num e" style={{ color: "var(--wa)" }}>{l.returned_qty ? fq(l.returned_qty) : ""}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="g g2" style={{ alignItems: "start" }}>
            <div className="card pad" style={{ background: "var(--sf2)", boxShadow: "none" }}>
              <div className="field" style={{ marginBottom: 6 }}>{tr("Payments", "ادائیگیاں")}</div>
              {s.payments.length === 0 && <div className="muted" style={{ fontSize: 13 }}>{tr("Nothing paid at sale time", "فروخت کے وقت کچھ ادا نہیں ہوا")}</div>}
              {s.payments.map((p: any, i: number) => <div key={i} className="row" style={{ fontSize: 13.5 }}><span style={{ flex: 1 }}>{methodLabel(p.method, ur)} {p.reference && <span className="faint num">· {p.reference}</span>}</span><span className="num">{rs(p.amount, { decimals: true })}</span></div>)}
              {s.returns.length > 0 && <>
                <div className="field" style={{ margin: "12px 0 6px" }}>{tr("Credit notes", "کریڈٹ نوٹ")}</div>
                {s.returns.map((r: any) => <div key={r.id} className="row" style={{ fontSize: 13.5 }}><span className="num" style={{ flex: 1 }}>{r.number} · {date(r.date)}</span><span className="num" style={{ color: "var(--wa)" }}>−{rs(r.total, { decimals: true })}</span></div>)}
              </>}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 4, fontSize: 13.5 }}>
              <span className="muted">{tr("Subtotal", "ذیلی کل")}</span><span className="num">{rs(s.subtotal, { decimals: true })}</span>
              <span className="muted">{tr("Discount", "رعایت")}</span><span className="num">−{rs(s.discount_total, { decimals: true })}</span>
              <span className="muted">{tr("Tax", "ٹیکس")} ({s.tax_rate}%)</span><span className="num">{rs(s.tax_total, { decimals: true })}</span>
              <span style={{ fontWeight: 800, fontSize: 15 }}>{tr("Total", "کل")}</span><span className="num" style={{ fontWeight: 800, fontSize: 18 }}>{rs(s.total, { decimals: true })}</span>
              <span className="muted">{tr("Paid", "ادا شدہ")}</span><span className="num">{rs(s.paid_total, { decimals: true })}</span>
              {s.change_given > 0 && <><span className="muted">{tr("Change given", "واپسی دی")}</span><span className="num">{rs(s.change_given, { decimals: true })}</span></>}
              {s.credit_amount > 0 && <><span className="muted">{tr("To khata", "کھاتہ میں")}</span><span className="num" style={{ color: "var(--wa)", fontWeight: 700 }}>{rs(s.credit_amount, { decimals: true })}</span></>}
              {s.cost_total !== undefined && <><span className="muted">{tr("Cost of goods", "مال کی لاگت")}</span><span className="num faint">{rs(s.cost_total, { decimals: true })}</span></>}
            </div>
          </div>
        </>
      )}
      {ret && s && <ReturnDialog sale={s} onClose={() => setRet(false)} onDone={() => { setRet(false); reload(); }} />}
    </Modal>
  );
}

function ReturnDialog({ sale, onClose, onDone }: { sale: any; onClose: () => void; onDone: () => void }) {
  const { tr, lang, withApproval, toast } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const [ref] = useState(() => newRef("ret"));
  const [qty, setQty] = useState<Record<number, string>>({});
  const [restock, setRestock] = useState<Record<number, boolean>>({});
  const [method, setMethod] = useState(sale.customer ? "khata" : "cash");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const open = sale.lines.filter((l: any) => l.qty - l.returned_qty > 0);
  const total = open.reduce((a: number, l: any) => a + (num(qty[l.id]) / l.qty) * l.line_total, 0) * (1 + sale.tax_rate / 100);
  const lines = open.filter((l: any) => num(qty[l.id]) > 0).map((l: any) => ({ sale_line: l.id, qty: qty[l.id], restock: l.mix_job ? false : restock[l.id] !== false }));
  const bad = open.some((l: any) => num(qty[l.id]) > l.qty - l.returned_qty);
  const submit = async () => {
    setBusy(true);
    try {
      const r: any = await withApproval((approval) => api(`sales/${sale.id}/return`, { body: { client_ref: ref, lines, refund_method: method, reason, approval } }));
      toast(`${tr("Credit note", "کریڈٹ نوٹ")} ${r.number} · ${rs(r.total)}`, "ok");
      onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={`${tr("Return against", "واپسی برائے")} ${sale.number}`} sub={tr("Creates a credit note. The original invoice stays unchanged.", "کریڈٹ نوٹ بنتا ہے۔ اصل انوائس تبدیل نہیں ہوتا۔")} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!lines.length || bad || !reason.trim() || busy} onClick={submit}>{tr("Post credit note", "کریڈٹ نوٹ پوسٹ کریں")} · <span className="num">~{rs(total)}</span></button></>}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Can return", "واپس ہو سکتا")}</th><th className="e">{tr("Return qty", "واپسی مقدار")}</th><th>{tr("Back to stock?", "اسٹاک میں واپس؟")}</th></tr></thead>
        <tbody>{open.map((l: any) => (
          <tr key={l.id}>
            <td><div style={{ fontWeight: 600 }}>{ur ? l.name_ur : l.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{l.code}</div></td>
            <td className="num e">{fq(l.qty - l.returned_qty)}</td>
            <td className="e"><input className="input num" style={{ width: 90, height: 38, textAlign: "end" }} inputMode="decimal" value={qty[l.id] || ""} aria-invalid={num(qty[l.id]) > l.qty - l.returned_qty}
              onChange={(e) => setQty({ ...qty, [l.id]: e.target.value.replace(/[^\d.]/g, "") })} /></td>
            <td>{l.mix_job ? <span className="badge b-wa">{tr("Tinted — not restocked", "ٹنٹ شدہ — اسٹاک میں نہیں")}</span>
              : <label className="row" style={{ gap: 6, fontSize: 13 }}><input type="checkbox" checked={restock[l.id] !== false} onChange={(e) => setRestock({ ...restock, [l.id]: e.target.checked })} />{tr("Restock (sealed, resaleable)", "اسٹاک میں (بند، قابل فروخت)")}</label>}</td>
          </tr>))}</tbody>
      </table></div>
      <div className="g g2">
        <Field label={tr("Refund as", "ریفنڈ بذریعہ")}>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {sale.customer && <option value="khata">{tr("Reduce khata balance", "کھاتہ بیلنس کم کریں")}</option>}
            <option value="cash">{tr("Cash", "نقد")}</option><option value="bank">{tr("Bank", "بینک")}</option><option value="jazzcash">JazzCash</option><option value="easypaisa">Easypaisa</option>
          </select>
        </Field>
        <Field label={tr("Reason (required)", "وجہ (ضروری)")}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("e.g. wrong shade, extra tin", "مثلاً غلط شیڈ، اضافی ڈبہ")} /></Field>
      </div>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Refunds need a manager. Items not restocked are written off as stock loss.", "ریفنڈ کے لیے مینیجر درکار ہے۔ جو آئٹمز اسٹاک میں نہیں جاتے وہ نقصان میں لکھے جاتے ہیں۔")}</div>
    </Modal>
  );
}

function ShiftClose() {
  const { tr, lang, bumpShift, toast } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const cur = useApi<any>("shifts/current");
  const hist = useApi<any>("shifts?page_size=10");
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const s = cur.data;
  const diff = counted === "" || !s ? null : num(counted) - num(s.expected_cash);
  const close = async () => {
    setBusy(true);
    try {
      const r: any = await api(`shifts/${s.id}/close`, { body: { counted_cash: counted, note } });
      toast(`${tr("Shift closed", "شفٹ بند")} · ${tr("difference", "فرق")} ${rs(r.difference, { sign: true })}`, "ok");
      cur.reload(); hist.reload(); bumpShift(); setCounted("");
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <div className="g g-side" style={{ alignItems: "start" }}>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 className="h2">{tr("Close my shift", "میری شفٹ بند کریں")}</h2>
        {!s && <div className="muted">{tr("You have no open shift.", "آپ کی کوئی شفٹ کھلی نہیں۔")}</div>}
        {s && <>
          <div className="muted" style={{ fontSize: 13 }}>{tr("Opened", "کھولی")} <span className="num">{date(s.opened_at)} {time(s.opened_at)}</span> · <span className="num">{s.invoices}</span> {tr("invoices", "انوائس")}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 5, fontSize: 13.5 }}>
            <span className="muted">{tr("Opening float", "ابتدائی نقد")}</span><span className="num">{rs(s.opening_float)}</span>
            <span className="muted">{tr("Cash sales", "نقد فروخت")}</span><span className="num">{rs(s.sales_by_method?.cash)}</span>
            <span className="muted">{tr("Khata collected in cash", "کھاتہ وصولی نقد")}</span><span className="num">{rs(s.khata_receipts?.cash)}</span>
            <span className="muted">{tr("Cash refunds", "نقد ریفنڈ")}</span><span className="num">−{rs(s.refunds?.cash)}</span>
            <span style={{ fontWeight: 800 }}>{tr("Expected in drawer", "دراز میں متوقع")}</span><span className="num" style={{ fontWeight: 800, fontSize: 17 }}>{rs(s.expected_cash, { decimals: true })}</span>
          </div>
          <div className="faint" style={{ fontSize: 12 }}>{["bank", "card", "jazzcash", "easypaisa"].map((m) => `${methodLabel(m, ur)} ${rs(s.expected_other?.[m])}`).join(" · ")}</div>
          <Field label={tr("Cash counted in drawer", "دراز میں گنی گئی نقدی")}><MoneyInput value={counted} onChange={setCounted} /></Field>
          {diff !== null && <div className="badge" style={{ height: "auto", padding: "8px 12px", background: Math.abs(diff) < 1 ? "var(--oks)" : "var(--was)", color: Math.abs(diff) < 1 ? "var(--ok)" : "var(--wa)" }}>
            {Math.abs(diff) < 1 ? tr("Drawer matches", "دراز درست ہے") : diff > 0 ? tr("Cash over by", "نقد زیادہ") : tr("Cash short by", "نقد کم")} <span className="num">{rs(Math.abs(diff), { decimals: true })}</span></div>}
          <Field label={tr("Note", "نوٹ")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <button className="btn pri" disabled={counted === "" || busy} onClick={close}>{tr("Close shift", "شفٹ بند کریں")}</button>
          <div className="faint" style={{ fontSize: 12 }}>{tr("Any difference is booked to Cash over/short in the ledger.", "کوئی بھی فرق لیجر میں کیش اوور/شارٹ میں درج ہوتا ہے۔")}</div>
        </>}
      </section>
      <section className="card" style={{ overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}><h2 className="h2">{tr("Recent shifts", "حالیہ شفٹیں")}</h2></div>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Cashier", "کیشیئر")}</th><th>{tr("Opened", "کھولی")}</th><th className="hide-sm">{tr("Closed", "بند")}</th><th className="e">{tr("Sales", "فروخت")}</th><th className="e">{tr("Expected", "متوقع")}</th><th className="e">{tr("Counted", "گنی")}</th><th className="e">{tr("Diff.", "فرق")}</th></tr></thead>
          <tbody>{hist.data?.results.map((h: any) => (
            <tr key={h.id}><td>{h.user}</td><td className="num">{date(h.opened_at, true)}</td><td className="num hide-sm">{h.closed_at ? time(h.closed_at) : <Badge cls="b-ok">{tr("Open", "کھلی")}</Badge>}</td>
              <td className="num e">{rs(h.sales_total)}</td><td className="num e">{rs(h.expected_cash)}</td><td className="num e">{h.counted_cash !== null ? rs(h.counted_cash) : "—"}</td>
              <td className="num e" style={{ color: h.difference ? (h.difference > 0 ? "var(--ok)" : "var(--dg)") : "var(--fa)", fontWeight: 700 }}>{h.difference !== null ? rs(h.difference, { sign: true, decimals: true }) : "—"}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
    </div>
  );
}
