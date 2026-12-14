"use client";

import { Fragment, useState } from "react";
import { Icon } from "@/components/Icon";
import { Field, MethodSelect, MoneyInput, Pager } from "@/components/pickers";
import { Badge, Confirm, Empty, ErrorBox, Modal, PageHead, Skeleton, Tabs, methodLabel, useDebounced } from "@/components/ui";
import { api, newRef } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, rs } from "@/lib/fmt";

type Tab = "chart" | "journals" | "expenses";
const TYPE: Record<string, [string, string]> = { asset: ["Assets", "اثاثے"], liability: ["Liabilities", "واجبات"], equity: ["Equity", "سرمایہ"], income: ["Income", "آمدنی"], expense: ["Expenses & costs", "اخراجات اور لاگت"] };

export default function Accounts() {
  const { tr, can } = useApp();
  const [tab, setTab] = useState<Tab>(can("journals") || can("reports") ? "chart" : "expenses");
  const [dlg, setDlg] = useState<"expense" | "drawing" | "transfer" | "journal" | null>(null);
  const [tick, setTick] = useState(0);
  const opts: [Tab, string][] = [];
  if (can("journals") || can("reports")) opts.push(["chart", tr("Chart of accounts", "کھاتوں کی فہرست")], ["journals", tr("Journal entries", "جرنل اندراجات")]);
  if (can("expenses")) opts.push(["expenses", tr("Expenses", "اخراجات")]);
  return (
    <main className="content">
      <PageHead title={tr("Accounts", "حسابات")} sub={tr("Double-entry books. Every sale, receipt, purchase, mix and expense posts a balanced journal; posted entries are corrected by reversal, never edited.", "دوہرا اندراج۔ ہر لین دین متوازن جرنل بناتا ہے؛ درستگی ریورسل سے، ترمیم سے نہیں۔")}>
        {can("expenses") && <button className="btn pri" onClick={() => setDlg("expense")}><Icon name="plus" size={16} />{tr("Record expense", "خرچ درج کریں")}</button>}
        {can("journals") && <>
          <button className="btn" onClick={() => setDlg("transfer")}><Icon name="refresh" size={16} />{tr("Bank deposit / transfer", "بینک جمع / منتقلی")}</button>
          <button className="btn" onClick={() => setDlg("drawing")}><Icon name="wallet" size={16} />{tr("Owner drawing", "مالک کی نکاسی")}</button>
          <button className="btn" onClick={() => setDlg("journal")}><Icon name="edit" size={16} />{tr("Manual journal", "دستی جرنل")}</button>
        </>}
      </PageHead>
      {opts.length > 1 && <Tabs value={tab} onChange={setTab} options={opts} />}
      <div style={{ marginTop: 18 }} key={tick}>
        {tab === "chart" && <Chart />}
        {tab === "journals" && <Journals />}
        {tab === "expenses" && <Expenses />}
      </div>
      {dlg === "expense" && <ExpenseDialog onClose={() => setDlg(null)} onDone={() => { setDlg(null); setTick((t) => t + 1); }} />}
      {dlg === "drawing" && <MoneyDialog kind="drawing" onClose={() => setDlg(null)} onDone={() => { setDlg(null); setTick((t) => t + 1); }} />}
      {dlg === "transfer" && <MoneyDialog kind="transfer" onClose={() => setDlg(null)} onDone={() => { setDlg(null); setTick((t) => t + 1); }} />}
      {dlg === "journal" && <JournalDialog onClose={() => setDlg(null)} onDone={() => { setDlg(null); setTick((t) => t + 1); }} />}
    </main>
  );
}

function Chart() {
  const { tr, lang, can, toast } = useApp();
  const onErr = useErr();
  const { data, error, loading, reload } = useApi<any[]>("accounts");
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ code: "", name_en: "", name_ur: "" });
  const save = async () => { try { await api("accounts", { body: f }); toast(tr("Expense category added", "خرچ کی مد شامل"), "ok"); setAdd(false); reload(); } catch (e) { onErr(e); } };
  const groups = ["asset", "liability", "equity", "income", "expense"];
  return (
    <>
      <ErrorBox error={error} onRetry={reload} />
      {loading && !data && <Skeleton h={300} />}
      <div className="g g2" style={{ alignItems: "start" }}>
        {data && groups.map((g) => {
          const rows = data.filter((a) => a.type === g);
          const total = rows.reduce((s, a) => s + num(a.balance), 0);
          return (
            <section key={g} className="card" style={{ overflow: "hidden" }}>
              <div className="row" style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}>
                <h2 className="h2">{tr(TYPE[g][0], TYPE[g][1])}</h2><div className="sp" />
                {g === "expense" && can("journals") && <button className="btn sm" onClick={() => setAdd(true)}><Icon name="plus" size={14} />{tr("Category", "مد")}</button>}
                <span className="num" style={{ fontWeight: 800 }}>{rs(total, { decimals: true })}</span>
              </div>
              <table className="t"><tbody>{rows.map((a) => (
                <tr key={a.code}><td className="num faint" style={{ width: 64 }}>{a.code}</td><td>{lang === "ur" && a.name_ur ? a.name_ur : a.name_en}</td>
                  <td className="num e" style={{ fontWeight: 600, color: a.balance < 0 ? "var(--dg)" : a.balance ? undefined : "var(--fa)" }}>{rs(a.balance, { decimals: true })}</td></tr>
              ))}</tbody></table>
            </section>
          );
        })}
      </div>
      {add && <Modal title={tr("New expense category", "خرچ کی نئی مد")} onClose={() => setAdd(false)}
        footer={<><button className="btn" onClick={() => setAdd(false)}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" onClick={save}>{tr("Add", "شامل کریں")}</button></>}>
        <Field label={tr("Code (6xxx)", "کوڈ (6xxx)")}><input className="input num" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="6070" /></Field>
        <Field label={tr("Name", "نام")}><input className="input" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} /></Field>
        <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => setF({ ...f, name_ur: e.target.value })} /></Field>
      </Modal>}
    </>
  );
}

const SRC: Record<string, [string, string]> = {
  sale: ["Sale", "فروخت"], receipt: ["Khata receipt", "کھاتہ وصولی"], return: ["Credit note", "کریڈٹ نوٹ"], reversal: ["Reversal", "ریورسل"], stock: ["Stock", "اسٹاک"], grn: ["Goods received", "مال وصول"], bill: ["Supplier bill", "سپلائر بل"],
  supplier_payment: ["Supplier payment", "سپلائر ادائیگی"], purchase_return: ["Purchase return", "خریداری واپسی"], mix: ["Tint mix", "ٹنٹ مکس"], expense: ["Expense", "خرچ"],
  drawing: ["Drawing", "نکاسی"], transfer: ["Transfer", "منتقلی"], manual: ["Manual", "دستی"], adjustment: ["Stock adjustment", "اسٹاک ایڈجسٹمنٹ"], count: ["Stock count", "گنتی"], shift: ["Shift close", "شفٹ"], opening: ["Opening", "ابتدائی"],
};

function Journals() {
  const { tr, lang, can, toast } = useApp();
  const onErr = useErr();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [src, setSrc] = useState("");
  const [page, setPage] = useState(1);
  const { data, reload } = useApi<any>(`journals?search=${encodeURIComponent(dq)}&source_type=${src}&page=${page}`);
  const [open, setOpen] = useState<number | null>(null);
  const [rev, setRev] = useState<any | null>(null);
  const reverse = async () => { try { const r: any = await api(`journals/${rev.id}/reverse`, { body: {} }); toast(`${tr("Reversed by", "ریورس")} ${r.number}`, "ok"); setRev(null); reload(); } catch (e) { onErr(e); } };
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 14 }}>
        <label className="search" style={{ background: "var(--sf)", flex: "1 1 260px" }}><Icon name="search" style={{ color: "var(--mu)" }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={tr("Entry no., memo or document", "اندراج نمبر، تفصیل یا دستاویز")} aria-label={tr("Search", "تلاش")} /></label>
        <select className="input" style={{ width: 200, height: 40 }} value={src} onChange={(e) => { setSrc(e.target.value); setPage(1); }}>
          <option value="">{tr("All sources", "تمام ذرائع")}</option>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{tr(v[0], v[1])}</option>)}
        </select>
      </div>
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Entry", "اندراج")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Source", "ذریعہ")}</th><th>{tr("Memo", "تفصیل")}</th><th className="e">{tr("Amount", "رقم")}</th><th /></tr></thead>
          <tbody>{data?.results.map((j: any) => (
            <Fragment key={j.id}>
              <tr className="clickrow" onClick={() => setOpen(open === j.id ? null : j.id)} aria-selected={open === j.id}>
                <th scope="row" className="num">{j.number}{j.reversal_of && <div className="faint" style={{ fontSize: 11 }}>↺ {j.reversal_of}</div>}</th><td className="num">{date(j.date, true)}</td>
                <td><Badge cls="b-mu">{tr(SRC[j.source_type]?.[0] || j.source_type, SRC[j.source_type]?.[1] || j.source_type)}</Badge> <span className="num faint" style={{ fontSize: 11.5 }}>{j.source_no}</span></td>
                <td className="muted" style={{ maxWidth: 360 }}>{j.memo}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(j.total, { decimals: true })}</td>
                <td className="e">{can("journals") && ["manual", "drawing", "transfer", "expense"].includes(j.source_type) && !j.reversal_of && <button className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setRev(j); }}>{tr("Reverse", "ریورس")}</button>}</td>
              </tr>
              {open === j.id && <tr><td colSpan={6} style={{ background: "var(--sf2)" }}>
                <table className="t" style={{ fontSize: 12.5 }}><thead><tr><th>{tr("Account", "کھاتہ")}</th><th>{tr("Party", "فریق")}</th><th className="e">{tr("Debit", "نام")}</th><th className="e">{tr("Credit", "جمع")}</th></tr></thead>
                  <tbody>{j.lines.map((l: any, i: number) => <tr key={i}><td><span className="num faint">{l.account}</span> {lang === "ur" && l.name_ur ? l.name_ur : l.name_en}</td><td className="muted">{l.party}</td><td className="num e">{l.debit ? rs(l.debit, { decimals: true }) : ""}</td><td className="num e">{l.credit ? rs(l.credit, { decimals: true }) : ""}</td></tr>)}</tbody></table>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 6 }}>{tr("Posted by", "پوسٹ کنندہ")} {j.user}</div>
              </td></tr>}
            </Fragment>
          ))}</tbody>
        </table></div>
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
      {rev && <Confirm title={`${tr("Reverse", "ریورس")} ${rev.number}?`} body={tr("A new entry with opposite amounts will be posted. The original stays in the books.", "مخالف رقم کا نیا اندراج بنے گا۔ اصل اندراج برقرار رہے گا۔")} yes={tr("Post reversal", "ریورسل پوسٹ کریں")} onNo={() => setRev(null)} onYes={reverse} />}
    </>
  );
}

function Expenses() {
  const { tr, lang } = useApp();
  const [page, setPage] = useState(1);
  const { data, error } = useApi<any>(`expenses?page=${page}`);
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <ErrorBox error={error} />
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("No.", "نمبر")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Category", "مد")}</th><th className="hide-sm">{tr("Details", "تفصیل")}</th><th>{tr("Paid by", "ادائیگی")}</th><th className="e">{tr("Amount", "رقم")}</th></tr></thead>
        <tbody>{data?.results.map((e: any) => (
          <tr key={e.id}><th scope="row" className="num">{e.number}</th><td className="num">{date(e.date)}</td><td>{lang === "ur" && e.category_ur ? e.category_ur : e.category}</td><td className="hide-sm muted">{e.memo}</td><td>{methodLabel(e.method, lang === "ur")}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(e.amount, { decimals: true })}</td></tr>
        ))}</tbody>
      </table></div>
      {data?.count === 0 && <Empty title={tr("No expenses recorded", "کوئی خرچ درج نہیں")} icon="wallet" />}
      {data && <Pager page={page} count={data.count} onPage={setPage} />}
    </section>
  );
}

function ExpenseDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { tr, lang, toast } = useApp();
  const onErr = useErr();
  const accts = useApi<any[]>("accounts");
  const [ref] = useState(() => newRef("exp"));
  const [cat, setCat] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [memo, setMemo] = useState("");
  const cats = (accts.data || []).filter((a) => a.is_expense_category);
  const submit = async () => { try { const r: any = await api("expenses", { body: { client_ref: ref, category: cat, amount, method, memo } }); toast(`${r.number} · ${rs(r.amount)}`, "ok"); onDone(); } catch (e) { onErr(e); } };
  return (
    <Modal title={tr("Record expense", "خرچ درج کریں")} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!cat || num(amount) <= 0} onClick={submit}>{tr("Save", "محفوظ کریں")}</button></>}>
      <Field label={tr("Category", "مد")}><select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">—</option>{cats.map((a) => <option key={a.id} value={a.id}>{a.code} · {lang === "ur" && a.name_ur ? a.name_ur : a.name_en}</option>)}</select></Field>
      <Field label={tr("Amount", "رقم")}><MoneyInput value={amount} onChange={setAmount} /></Field>
      <Field label={tr("Paid from", "کہاں سے ادا")}><MethodSelect value={method} onChange={setMethod} /></Field>
      <Field label={tr("Details", "تفصیل")}><input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={tr("e.g. electricity bill November", "مثلاً بجلی کا بل نومبر")} /></Field>
    </Modal>
  );
}

function MoneyDialog({ kind, onClose, onDone }: { kind: "drawing" | "transfer"; onClose: () => void; onDone: () => void }) {
  const { tr, toast } = useApp();
  const onErr = useErr();
  const [amount, setAmount] = useState("");
  const [from, setFrom] = useState("cash");
  const [to, setTo] = useState("bank");
  const [memo, setMemo] = useState("");
  const submit = async () => {
    try {
      const r: any = kind === "drawing" ? await api("accounts/drawing", { body: { amount, method: from, memo } }) : await api("accounts/transfer", { body: { amount, from, to, memo } });
      toast(`${r.number} ${tr("posted", "پوسٹ")}`, "ok"); onDone();
    } catch (e) { onErr(e); }
  };
  return (
    <Modal title={kind === "drawing" ? tr("Owner drawing", "مالک کی نکاسی") : tr("Move money between accounts", "کھاتوں میں رقم منتقل کریں")}
      sub={kind === "drawing" ? tr("Money the owner takes out. Reduces equity, not an expense.", "مالک کی نکالی گئی رقم۔ سرمایہ کم ہوتا ہے، یہ خرچ نہیں۔") : tr("e.g. depositing the day's cash in the bank, or settling a JazzCash wallet to the bank.", "مثلاً دن کی نقدی بینک میں جمع، یا جاز کیش سے بینک۔")}
      onClose={onClose} footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={num(amount) <= 0 || (kind === "transfer" && from === to)} onClick={submit}>{tr("Post", "پوسٹ کریں")}</button></>}>
      <Field label={tr("Amount", "رقم")}><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
      <div className="g g2">
        <Field label={tr("From", "سے")}><MethodSelect value={from} onChange={setFrom} /></Field>
        {kind === "transfer" && <Field label={tr("To", "کو")}><MethodSelect value={to} onChange={setTo} /></Field>}
      </div>
      <Field label={tr("Note", "نوٹ")}><input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} /></Field>
    </Modal>
  );
}

function JournalDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { tr, toast } = useApp();
  const onErr = useErr();
  const accts = useApi<any[]>("accounts");
  const [memo, setMemo] = useState("");
  const [lines, setLines] = useState([{ account: "", debit: "", credit: "" }, { account: "", debit: "", credit: "" }]);
  const dr = lines.reduce((a, l) => a + num(l.debit), 0), cr = lines.reduce((a, l) => a + num(l.credit), 0);
  const balanced = dr > 0 && Math.abs(dr - cr) < 0.005;
  const control = ["1100", "2000", "1200", "2010", "1210"];
  const submit = async () => { try { const r: any = await api("journals", { body: { memo, lines: lines.filter((l) => l.account) } }); toast(`${r.number} ${tr("posted", "پوسٹ")}`, "ok"); onDone(); } catch (e) { onErr(e); } };
  const upd = (i: number, k: string, v: string) => setLines(lines.map((l, j) => (j === i ? { ...l, [k]: v } : l)));
  return (
    <Modal wide title={tr("Manual journal", "دستی جرنل")} sub={tr("For corrections and opening balances. Khata, supplier and stock accounts can only change from their own screens.", "درستگی اور ابتدائی بیلنس کے لیے۔ کھاتہ، سپلائر اور اسٹاک اپنی اسکرین سے ہی بدلتے ہیں۔")} onClose={onClose}
      footer={<><span className="num" style={{ marginInlineEnd: "auto", fontWeight: 700, color: balanced ? "var(--ok)" : "var(--dg)" }}>Dr {rs(dr, { decimals: true })} · Cr {rs(cr, { decimals: true })}</span>
        <button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!balanced || !memo.trim()} onClick={submit}>{tr("Post journal", "جرنل پوسٹ کریں")}</button></>}>
      <Field label={tr("Description", "تفصیل")}><input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} /></Field>
      <table className="t"><thead><tr><th>{tr("Account", "کھاتہ")}</th><th className="e">{tr("Debit", "نام")}</th><th className="e">{tr("Credit", "جمع")}</th><th /></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={i}>
            <td><select className="input" style={{ height: 38 }} value={l.account} onChange={(e) => upd(i, "account", e.target.value)}><option value="">—</option>{accts.data?.filter((a) => !control.includes(a.code)).map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name_en}</option>)}</select></td>
            <td className="e"><input className="input num" style={{ width: 120, height: 38, textAlign: "end" }} value={l.debit} onChange={(e) => upd(i, "debit", e.target.value.replace(/[^\d.]/g, ""))} /></td>
            <td className="e"><input className="input num" style={{ width: 120, height: 38, textAlign: "end" }} value={l.credit} onChange={(e) => upd(i, "credit", e.target.value.replace(/[^\d.]/g, ""))} /></td>
            <td>{lines.length > 2 && <button className="btn sm icon ghost" aria-label={tr("Remove", "ہٹائیں")} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>}</td>
          </tr>
        ))}</tbody></table>
      <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => setLines([...lines, { account: "", debit: "", credit: "" }])}><Icon name="plus" size={14} />{tr("Add line", "لائن شامل کریں")}</button>
    </Modal>
  );
}
