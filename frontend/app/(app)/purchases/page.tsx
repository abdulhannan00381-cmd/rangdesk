"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { ExportMenu, Field, MethodSelect, MoneyInput, Pager, SkuSearch, skuLabel, useSkus } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Modal, PageHead, Skeleton, Swatch, Tabs } from "@/components/ui";
import { api, newRef } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, qty as fq, rs, todayISO } from "@/lib/fmt";

type Tab = "orders" | "receipts" | "bills" | "payments" | "suppliers" | "reorder" | "returns";

export default function Purchases() {
  const { tr, can } = useApp();
  const [tab, setTab] = useState<Tab>("orders");
  const [newPo, setNewPo] = useState<any[] | null>(null);
  const [receive, setReceive] = useState<any | null>(null);
  const opts: [Tab, string][] = [["orders", tr("Purchase orders", "خریداری آرڈر")], ["receipts", tr("Goods received", "وصول شدہ مال")], ["bills", tr("Supplier bills", "سپلائر بل")],
    ["payments", tr("Payments", "ادائیگیاں")], ["suppliers", tr("Suppliers", "سپلائرز")], ["reorder", tr("Reorder list", "ری آرڈر فہرست")], ["returns", tr("Returns to supplier", "سپلائر کو واپسی")]];
  return (
    <main className="content">
      <PageHead title={tr("Purchases", "خریداری")} sub={tr("Order → receive goods (stock goes up) → enter supplier bill (payable) → pay. A bill never changes stock.", "آرڈر ← مال وصول (اسٹاک بڑھتا ہے) ← سپلائر بل (واجب) ← ادائیگی۔ بل اسٹاک نہیں بدلتا۔")}>
        {can("stock_receive") && <button className="btn" onClick={() => setReceive({})}><Icon name="truck" size={16} />{tr("Receive without PO", "بغیر آرڈر وصولی")}</button>}
        {can("purchase_order") && <button className="btn pri" onClick={() => setNewPo([])}><Icon name="plus" size={16} />{tr("New purchase order", "نیا خریداری آرڈر")}</button>}
      </PageHead>
      <Tabs value={tab} onChange={setTab} options={opts} />
      <div style={{ marginTop: 18 }}>
        {tab === "orders" && <Orders onReceive={(po) => setReceive(po)} />}
        {tab === "receipts" && <Receipts />}
        {tab === "bills" && <Bills />}
        {tab === "payments" && <Payments />}
        {tab === "suppliers" && <Suppliers />}
        {tab === "reorder" && <Reorder onOrder={(lines) => setNewPo(lines)} />}
        {tab === "returns" && <Returns />}
      </div>
      {newPo && <PoEditor initial={newPo} onClose={() => setNewPo(null)} onSaved={() => { setNewPo(null); setTab("orders"); }} />}
      {receive && <ReceiveDialog po={receive.id ? receive : null} onClose={() => setReceive(null)} onDone={() => { setReceive(null); setTab("receipts"); }} />}
    </main>
  );
}

const PO_ST: Record<string, [string, string, string]> = {
  draft: ["b-mu", "Draft", "مسودہ"], ordered: ["b-in", "Ordered", "آرڈر شدہ"], partial: ["b-wa", "Part received", "جزوی وصول"], received: ["b-ok", "Received", "وصول"], cancelled: ["b-dg", "Cancelled", "منسوخ"],
};

function Orders({ onReceive }: { onReceive: (po: any) => void }) {
  const { tr } = useApp();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useApi<any>(`purchase-orders?status=${status}&page=${page}`);
  const [view, setView] = useState<number | null>(null);
  return (
    <>
      <div className="row scroll" style={{ gap: 6, overflowX: "auto", marginBottom: 14 }}>
        {[["", tr("All", "تمام")], ["ordered,partial", tr("Open", "کھلے")], ["received", tr("Received", "وصول")], ["draft", tr("Draft", "مسودہ")], ["cancelled", tr("Cancelled", "منسوخ")]].map(([v, l]) =>
          <button key={v} className="chip" aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }} style={{ height: 36 }}>{l}</button>)}
      </div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>PO</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Supplier", "سپلائر")}</th><th className="hide-sm">{tr("Expected", "متوقع")}</th><th>{tr("Status", "حیثیت")}</th><th className="hide-sm">{tr("Progress", "پیش رفت")}</th><th className="e">{tr("Total", "کل")}</th></tr></thead>
          <tbody>
            {list.loading && !list.data && Array.from({ length: 6 }).map((_, i) => <tr key={i}><td colSpan={7}><Skeleton h={16} /></td></tr>)}
            {list.data?.results.map((p: any) => (
              <tr key={p.id} className="clickrow" tabIndex={0} onClick={() => setView(p.id)} onKeyDown={(e) => e.key === "Enter" && setView(p.id)}>
                <th scope="row" className="num">{p.number}</th><td className="num">{date(p.date)}</td><td>{p.supplier_name}</td><td className="num hide-sm">{p.expected_date ? date(p.expected_date) : "—"}</td>
                <td><Badge cls={PO_ST[p.status]?.[0]}>{tr(PO_ST[p.status]?.[1] || p.status, PO_ST[p.status]?.[2] || p.status)}</Badge></td>
                <td className="hide-sm"><div className="steps">
                  <span data-done={p.received}><i>1</i>{tr("Received", "وصول")}</span><span data-done={p.billed}><i>2</i>{tr("Billed", "بل")}</span><span data-done={p.paid}><i>3</i>{tr("Paid", "ادا")}</span>
                </div></td>
                <td className="num e" style={{ fontWeight: 700 }}>{rs(p.total)}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {list.data?.count === 0 && <Empty title={tr("No purchase orders", "کوئی آرڈر نہیں")} icon="purchases" />}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </section>
      {view && <PoView id={view} onClose={() => setView(null)} onReceive={(po) => { setView(null); onReceive(po); }} onChanged={list.reload} />}
    </>
  );
}

function PoView({ id, onClose, onReceive, onChanged }: { id: number; onClose: () => void; onReceive: (po: any) => void; onChanged: () => void }) {
  const { tr, lang, can } = useApp();
  const onErr = useErr();
  const { data: p, reload } = useApi<any>(`purchase-orders/${id}`);
  const cancel = async () => { try { await api(`purchase-orders/${id}/cancel`, { method: "POST" }); reload(); onChanged(); } catch (e) { onErr(e); } };
  const open = p && ["ordered", "partial"].includes(p.status);
  return (
    <Modal wide title={p ? `${p.number} · ${p.supplier_name}` : "…"} sub={p ? `${date(p.date)} · ${p.user}` : ""} onClose={onClose}
      footer={p && <>
        {can("purchase_order") && !p.received && p.status !== "cancelled" && <button className="btn" style={{ color: "var(--dg)" }} onClick={cancel}>{tr("Cancel PO", "آرڈر منسوخ")}</button>}
        {can("stock_receive") && open && <button className="btn pri" onClick={() => onReceive(p)}><Icon name="truck" size={16} />{tr("Receive goods", "مال وصول کریں")}</button>}
      </>}>
      {!p && <Skeleton h={200} />}
      {p && <>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Ordered", "آرڈر")}</th><th className="e">{tr("Received", "وصول")}</th><th className="e">{tr("Pending", "باقی")}</th><th className="e">{tr("Unit cost", "فی یونٹ لاگت")}</th></tr></thead>
          <tbody>{p.lines.map((l: any) => (
            <tr key={l.id}><td><div className="row" style={{ gap: 8 }}><Swatch hex={l.swatch} size={18} />{lang === "ur" ? l.name_ur : l.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{l.code}</div></td>
              <td className="num e">{fq(l.ordered)}</td><td className="num e" style={{ color: "var(--ok)" }}>{fq(l.received)}</td><td className="num e" style={{ fontWeight: 700, color: l.pending ? "var(--wa)" : "var(--fa)" }}>{fq(l.pending)}</td><td className="num e">{rs(l.unit_cost, { decimals: true })}</td></tr>
          ))}</tbody>
        </table></div>
        <div className="g g2">
          <div><div className="field" style={{ marginBottom: 6 }}>{tr("Goods receipts", "مال کی وصولیاں")}</div>
            {p.receipts.length === 0 && <div className="muted" style={{ fontSize: 13 }}>{tr("Nothing received yet", "ابھی کچھ وصول نہیں ہوا")}</div>}
            {p.receipts.map((g: any) => <div key={g.id} className="row" style={{ fontSize: 13.5 }}><span className="num" style={{ flex: 1 }}>{g.number} · {date(g.date)}</span>{g.billed ? <Badge cls="b-ok">{tr("Billed", "بل")}</Badge> : <Badge cls="b-wa">{tr("Not billed", "بل نہیں")}</Badge>}<span className="num">{rs(g.total)}</span></div>)}
          </div>
          <div><div className="field" style={{ marginBottom: 6 }}>{tr("Bills", "بل")}</div>
            {p.bills.length === 0 && <div className="muted" style={{ fontSize: 13 }}>—</div>}
            {p.bills.map((b: any) => <div key={b.id} className="row" style={{ fontSize: 13.5 }}><span className="num" style={{ flex: 1 }}>{b.number} · {b.supplier_invoice_no}</span><Badge cls={b.status === "paid" ? "b-ok" : "b-wa"}>{b.status}</Badge><span className="num">{rs(b.total)}</span></div>)}
          </div>
        </div>
      </>}
    </Modal>
  );
}

type PL = { sku: any; qty: string; unit_cost: string };

function PoEditor({ initial, onClose, onSaved }: { initial: any[]; onClose: () => void; onSaved: () => void }) {
  const { tr, lang, toast } = useApp();
  const onErr = useErr();
  const skus = useSkus();
  const sups = useApi<any[]>("suppliers");
  const [supplier, setSupplier] = useState("");
  const [expected, setExpected] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<PL[]>([]);
  const [seeded, setSeeded] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!seeded && skus.data && initial.length) {
    setLines(initial.map((r) => ({ sku: skus.data!.find((s: any) => s.id === r.sku), qty: String(r.suggested_qty || 1), unit_cost: String(r.unit_cost || "") })).filter((l) => l.sku));
    setSeeded(true);
  }
  const total = lines.reduce((a, l) => a + num(l.qty) * num(l.unit_cost), 0);
  const save = async (status: string) => {
    setBusy(true);
    try {
      const r: any = await api("purchase-orders", { body: { supplier, expected_date: expected || null, note, status, lines: lines.map((l) => ({ sku: l.sku.id, qty: l.qty, unit_cost: l.unit_cost })) } });
      toast(`${r.number} ${tr("saved", "محفوظ")}`, "ok"); onSaved();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={tr("New purchase order", "نیا خریداری آرڈر")} onClose={onClose}
      footer={<><span className="num" style={{ marginInlineEnd: "auto", fontWeight: 800, fontSize: 17 }}>{rs(total, { decimals: true })}</span>
        <button className="btn" disabled={!supplier || !lines.length || busy} onClick={() => save("draft")}>{tr("Save draft", "مسودہ")}</button>
        <button className="btn pri" disabled={!supplier || !lines.length || busy} onClick={() => save("ordered")}>{tr("Place order", "آرڈر دیں")}</button></>}>
      <div className="g g3">
        <Field label={tr("Supplier", "سپلائر")}><select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">—</option>{sups.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label={tr("Expected date", "متوقع تاریخ")}><input type="date" className="input num" value={expected} onChange={(e) => setExpected(e.target.value)} /></Field>
        <Field label={tr("Note", "نوٹ")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      {skus.data && <SkuSearch skus={skus.data.filter((s: any) => s.kind !== "mixed")} showCost onPick={(s) => !lines.some((l) => l.sku.id === s.id) && setLines([...lines, { sku: s, qty: "1", unit_cost: String(s.cost_price ?? "") }])} />}
      <LinesTable lines={lines} setLines={setLines} ur={lang === "ur"} tr={tr} />
    </Modal>
  );
}

function LinesTable({ lines, setLines, ur, tr }: { lines: PL[]; setLines: (l: PL[]) => void; ur: boolean; tr: (a: string, b: string) => string }) {
  return (
    <div className="tw"><table className="t">
      <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Unit cost", "فی یونٹ لاگت")}</th><th className="e">{tr("Amount", "رقم")}</th><th /></tr></thead>
      <tbody>{lines.map((l, i) => (
        <tr key={l.sku.id}>
          <td><div style={{ fontWeight: 600 }}>{skuLabel(l.sku, ur)}</div><div className="num faint" style={{ fontSize: 11.5 }}>{l.sku.sku} · {tr("on hand", "موجود")} {fq(l.sku.on_hand)}</div></td>
          <td className="e"><input className="input num" style={{ width: 80, height: 36, textAlign: "end" }} inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/[^\d.]/g, "") } : x)))} /></td>
          <td className="e"><input className="input num" style={{ width: 110, height: 36, textAlign: "end" }} inputMode="decimal" value={l.unit_cost} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unit_cost: e.target.value.replace(/[^\d.]/g, "") } : x)))} /></td>
          <td className="num e" style={{ fontWeight: 700 }}>{rs(num(l.qty) * num(l.unit_cost), { decimals: true })}</td>
          <td><button className="btn sm icon ghost" aria-label={tr("Remove", "ہٹائیں")} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button></td>
        </tr>
      ))}</tbody>
    </table>{!lines.length && <div className="muted" style={{ textAlign: "center", padding: 16 }}>{tr("Search above to add products.", "اوپر تلاش کر کے پروڈکٹس شامل کریں۔")}</div>}</div>
  );
}

function ReceiveDialog({ po, onClose, onDone }: { po: any | null; onClose: () => void; onDone: () => void }) {
  const { tr, lang, settings, toast } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const skus = useSkus();
  const sups = useApi<any[]>("suppliers");
  const [ref] = useState(() => newRef("grn"));
  const [supplier, setSupplier] = useState(po ? String(po.supplier) : "");
  const [supplierRef, setSupplierRef] = useState("");
  const [loc, setLoc] = useState(String(po?.location || settings?.locations?.find((l) => l.kind === "godown")?.id || settings?.locations?.[0]?.id || ""));
  const [rows, setRows] = useState<any[]>(po ? po.lines.filter((l: any) => l.pending > 0).map((l: any) => ({ po_line: l.id, label: ur ? l.name_ur : l.name_en, code: l.code, pending: l.pending, qty: String(l.pending), unit_cost: String(l.unit_cost), lot_no: "", track_lot: l.track_lot })) : []);
  const [lines, setLines] = useState<PL[]>([]);
  const [busy, setBusy] = useState(false);
  const total = po ? rows.reduce((a, r) => a + num(r.qty) * num(r.unit_cost), 0) : lines.reduce((a, l) => a + num(l.qty) * num(l.unit_cost), 0);
  const submit = async () => {
    setBusy(true);
    try {
      const body = po ? { client_ref: ref, po: po.id, location: loc, supplier_ref: supplierRef, lines: rows.filter((r) => num(r.qty) > 0).map((r) => ({ po_line: r.po_line, qty: r.qty, unit_cost: r.unit_cost, lot_no: r.lot_no })) }
        : { client_ref: ref, supplier, location: loc, supplier_ref: supplierRef, lines: lines.map((l) => ({ sku: l.sku.id, qty: l.qty, unit_cost: l.unit_cost })) };
      const g: any = await api("grns", { body });
      toast(`${g.number} · ${tr("stock updated", "اسٹاک اپڈیٹ")} · ${rs(g.total)}`, "ok"); onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={po ? `${tr("Receive goods for", "مال وصول برائے")} ${po.number}` : tr("Receive goods (no PO)", "مال وصول (بغیر آرڈر)")} sub={tr("Stock increases now. Enter the supplier bill later from Bills.", "اسٹاک ابھی بڑھے گا۔ سپلائر کا بل بعد میں درج کریں۔")} onClose={onClose}
      footer={<><span className="num" style={{ marginInlineEnd: "auto", fontWeight: 800, fontSize: 17 }}>{rs(total, { decimals: true })}</span><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button>
        <button className="btn pri" disabled={busy || (po ? !rows.some((r) => num(r.qty) > 0) : !supplier || !lines.length)} onClick={submit}>{tr("Post receipt", "وصولی پوسٹ کریں")}</button></>}>
      <div className="g g3">
        {!po && <Field label={tr("Supplier", "سپلائر")}><select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">—</option>{sups.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
        <Field label={tr("Into location", "مقام")}><select className="input" value={loc} onChange={(e) => setLoc(e.target.value)}>{settings?.locations?.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
        <Field label={tr("Supplier delivery note no.", "سپلائر ڈیلیوری نوٹ")}><input className="input num" value={supplierRef} onChange={(e) => setSupplierRef(e.target.value)} /></Field>
      </div>
      {po ? (
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("Pending", "باقی")}</th><th className="e">{tr("Receiving", "وصول")}</th><th className="e">{tr("Unit cost", "لاگت")}</th><th>{tr("Batch / lot", "بیچ")}</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.po_line}><td><div style={{ fontWeight: 600 }}>{r.label}</div><div className="num faint" style={{ fontSize: 11.5 }}>{r.code}</div></td><td className="num e">{fq(r.pending)}</td>
              <td className="e"><input className="input num" style={{ width: 80, height: 36, textAlign: "end" }} value={r.qty} aria-invalid={num(r.qty) > r.pending} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/[^\d.]/g, "") } : x)))} /></td>
              <td className="e"><input className="input num" style={{ width: 100, height: 36, textAlign: "end" }} value={r.unit_cost} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, unit_cost: e.target.value.replace(/[^\d.]/g, "") } : x)))} /></td>
              <td><input className="input num" style={{ width: 110, height: 36 }} placeholder={r.track_lot ? tr("lot no.", "بیچ نمبر") : "—"} value={r.lot_no} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, lot_no: e.target.value } : x)))} /></td></tr>
          ))}</tbody>
        </table></div>
      ) : (
        <>{skus.data && <SkuSearch skus={skus.data.filter((s: any) => s.kind !== "mixed")} showCost onPick={(s) => !lines.some((l) => l.sku.id === s.id) && setLines([...lines, { sku: s, qty: "1", unit_cost: String(s.cost_price ?? "") }])} />}
          <LinesTable lines={lines} setLines={setLines} ur={ur} tr={tr} /></>
      )}
    </Modal>
  );
}

function Receipts() {
  const { tr } = useApp();
  const [page, setPage] = useState(1);
  const [unbilled, setUnbilled] = useState(false);
  const list = useApi<any>(`grns?page=${page}&unbilled=${unbilled ? 1 : 0}`);
  return (
    <>
      <div className="row" style={{ marginBottom: 14 }}><label className="row" style={{ gap: 6 }}><input type="checkbox" checked={unbilled} onChange={(e) => { setUnbilled(e.target.checked); setPage(1); }} />{tr("Only not yet billed", "صرف بغیر بل")}</label></div>
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>GRN</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Supplier", "سپلائر")}</th><th className="hide-sm">PO</th><th className="hide-sm">{tr("Delivery note", "ڈیلیوری نوٹ")}</th><th>{tr("Bill", "بل")}</th><th className="e">{tr("Value", "مالیت")}</th></tr></thead>
          <tbody>{list.data?.results.map((g: any) => (
            <tr key={g.id}><th scope="row" className="num">{g.number}</th><td className="num">{date(g.date)}</td><td>{g.supplier_name}</td><td className="num hide-sm">{g.po || "—"}</td><td className="num hide-sm">{g.supplier_ref}</td>
              <td>{g.billed ? <Badge cls="b-ok">{tr("Billed", "بل")}</Badge> : <Badge cls="b-wa">{tr("Awaiting bill", "بل باقی")}</Badge>}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(g.total, { decimals: true })}</td></tr>
          ))}</tbody>
        </table></div>
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </section>
    </>
  );
}

function Bills() {
  const { tr, can, toast } = useApp();
  const [page, setPage] = useState(1);
  const list = useApi<any>(`bills?page=${page}`);
  const [entering, setEntering] = useState(false);
  const [paying, setPaying] = useState<any | null>(null);
  return (
    <>
      {can("supplier_bills") && <div className="row" style={{ marginBottom: 14, justifyContent: "flex-end" }}><button className="btn pri" onClick={() => setEntering(true)}><Icon name="plus" size={16} />{tr("Enter supplier bill", "سپلائر بل درج کریں")}</button></div>}
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Bill", "بل")}</th><th>{tr("Supplier", "سپلائر")}</th><th className="hide-sm">{tr("Their invoice", "ان کا انوائس")}</th><th className="hide-sm">{tr("Due", "واجب")}</th><th>{tr("Status", "حیثیت")}</th><th className="e">{tr("Total", "کل")}</th><th className="e">{tr("Open", "باقی")}</th><th /></tr></thead>
          <tbody>{list.data?.results.map((b: any) => (
            <tr key={b.id}><th scope="row" className="num">{b.number}<div className="faint" style={{ fontSize: 11 }}>{b.grns.join(", ")}</div></th><td>{b.supplier_name}</td><td className="num hide-sm">{b.supplier_invoice_no}</td>
              <td className="num hide-sm" style={{ color: b.open > 0 && b.due_date && b.due_date < todayISO() ? "var(--dg)" : undefined }}>{b.due_date ? date(b.due_date) : "—"}</td>
              <td><Badge cls={b.status === "paid" ? "b-ok" : b.status === "partial" ? "b-in" : "b-wa"}>{b.status === "paid" ? tr("Paid", "ادا") : b.status === "partial" ? tr("Part paid", "جزوی") : tr("Open", "باقی")}</Badge></td>
              <td className="num e">{rs(b.total, { decimals: true })}</td><td className="num e" style={{ fontWeight: 700 }}>{b.open ? rs(b.open, { decimals: true }) : "—"}</td>
              <td className="e">{b.open > 0 && can("supplier_pay") && <button className="btn sm" onClick={() => setPaying(b)}>{tr("Pay", "ادا کریں")}</button>}</td></tr>
          ))}</tbody>
        </table></div>
        {list.data?.count === 0 && <Empty title={tr("No bills yet", "ابھی کوئی بل نہیں")} />}
        {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      </section>
      {entering && <BillDialog onClose={() => setEntering(false)} onDone={() => { setEntering(false); list.reload(); toast(tr("Bill posted to payables", "بل واجبات میں درج"), "ok"); }} />}
      {paying && <PayDialog bill={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); list.reload(); }} />}
    </>
  );
}

function BillDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { tr } = useApp();
  const onErr = useErr();
  const sups = useApi<any[]>("suppliers");
  const accts = useApi<any[]>("accounts");
  const [supplier, setSupplier] = useState("");
  const grns = useApi<any>(supplier ? `grns?supplier=${supplier}&unbilled=1&page_size=100` : null);
  const [picked, setPicked] = useState<number[]>([]);
  const [inv, setInv] = useState("");
  const [due, setDue] = useState("");
  const [charges, setCharges] = useState("");
  const [chargesAcc, setChargesAcc] = useState("6030");
  const [busy, setBusy] = useState(false);
  const goods = (grns.data?.results || []).filter((g: any) => picked.includes(g.id)).reduce((a: number, g: any) => a + num(g.total), 0);
  const submit = async () => {
    setBusy(true);
    try { await api("bills", { body: { supplier, grns: picked, supplier_invoice_no: inv, due_date: due || null, other_charges: charges || 0, charges_account: chargesAcc } }); onDone(); }
    catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={tr("Enter supplier bill", "سپلائر بل درج کریں")} sub={tr("Match the bill to goods already received. Freight/loading can be added as an expense.", "بل کو وصول شدہ مال سے ملائیں۔ کرایہ/لوڈنگ اخراجات میں شامل ہو سکتا ہے۔")} onClose={onClose}
      footer={<><span className="num" style={{ marginInlineEnd: "auto", fontWeight: 800, fontSize: 17 }}>{rs(goods + num(charges), { decimals: true })}</span><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button>
        <button className="btn pri" disabled={!supplier || !picked.length || !inv.trim() || busy} onClick={submit}>{tr("Post bill", "بل پوسٹ کریں")}</button></>}>
      <div className="g g3">
        <Field label={tr("Supplier", "سپلائر")}><select className="input" value={supplier} onChange={(e) => { setSupplier(e.target.value); setPicked([]); }}><option value="">—</option>{sups.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label={tr("Supplier invoice no.", "سپلائر انوائس نمبر")}><input className="input num" value={inv} onChange={(e) => setInv(e.target.value)} /></Field>
        <Field label={tr("Due date", "آخری تاریخ")}><input type="date" className="input num" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
      </div>
      {supplier && <div>
        <div className="field" style={{ marginBottom: 6 }}>{tr("Unbilled goods receipts", "بغیر بل وصولیاں")}</div>
        {grns.data?.results.length === 0 && <div className="muted">{tr("No unbilled receipts for this supplier.", "اس سپلائر کی کوئی بغیر بل وصولی نہیں۔")}</div>}
        {grns.data?.results.map((g: any) => (
          <label key={g.id} className="list-item" style={{ cursor: "pointer" }}>
            <input type="checkbox" checked={picked.includes(g.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, g.id] : picked.filter((x) => x !== g.id))} />
            <span className="num" style={{ flex: 1 }}>{g.number} · {date(g.date)} {g.po && `· ${g.po}`} {g.supplier_ref && `· ${g.supplier_ref}`}</span><span className="num" style={{ fontWeight: 700 }}>{rs(g.total, { decimals: true })}</span>
          </label>
        ))}
      </div>}
      <div className="g g2">
        <Field label={tr("Other charges on the bill (freight, loading)", "دیگر چارجز (کرایہ، لوڈنگ)")}><MoneyInput value={charges} onChange={setCharges} /></Field>
        <Field label={tr("Charge to", "کس مد میں")}><select className="input" value={chargesAcc} onChange={(e) => setChargesAcc(e.target.value)}>{accts.data?.filter((a) => a.is_expense_category).map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name_en}</option>)}</select></Field>
      </div>
      <div className="faint" style={{ fontSize: 12 }}>{tr("If the bill amount differs from the received value, post the difference with a return or a manual journal.", "اگر بل کی رقم وصول شدہ مالیت سے مختلف ہو تو فرق واپسی یا جرنل سے درج کریں۔")}</div>
    </Modal>
  );
}

function PayDialog({ bill, supplier, onClose, onDone }: { bill?: any; supplier?: any; onClose: () => void; onDone: () => void }) {
  const { tr, toast } = useApp();
  const onErr = useErr();
  const [ref] = useState(() => newRef("spay"));
  const [amount, setAmount] = useState(String(bill ? bill.open : supplier?.balance || ""));
  const [method, setMethod] = useState("bank");
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r: any = await api("supplier-payments", { body: { client_ref: ref, supplier: bill ? bill.supplier : supplier.id, bill: bill?.id, amount, method, reference } });
      toast(`${r.number} · ${rs(r.amount)} ${tr("paid", "ادا")}`, "ok"); onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={tr("Pay supplier", "سپلائر کو ادائیگی")} sub={bill ? `${bill.number} · ${bill.supplier_name}` : supplier?.name} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={num(amount) <= 0 || busy} onClick={submit}>{tr("Record payment", "ادائیگی درج کریں")}</button></>}>
      <Field label={tr("Amount", "رقم")}><MoneyInput value={amount} onChange={setAmount} autoFocus /></Field>
      <Field label={tr("Paid from", "کہاں سے")}><MethodSelect value={method} onChange={setMethod} /></Field>
      <Field label={tr("Cheque / transfer reference", "چیک / ٹرانسفر حوالہ")}><input className="input num" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Records the payment only; it does not send money.", "صرف ادائیگی درج ہوتی ہے؛ رقم نہیں بھیجی جاتی۔")}</div>
    </Modal>
  );
}

function Payments() {
  const { tr } = useApp();
  const [page, setPage] = useState(1);
  const list = useApi<any>(`supplier-payments?page=${page}`);
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Payment", "ادائیگی")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Supplier", "سپلائر")}</th><th className="hide-sm">{tr("Bill", "بل")}</th><th>{tr("Method", "طریقہ")}</th><th className="e">{tr("Amount", "رقم")}</th></tr></thead>
        <tbody>{list.data?.results.map((p: any) => (
          <tr key={p.id}><th scope="row" className="num">{p.number}</th><td className="num">{date(p.date)}</td><td>{p.supplier_name}</td><td className="num hide-sm">{p.bill || tr("On account", "کھاتے میں")}</td>
            <td>{p.method === "cash" ? tr("Cash", "نقد") : p.method === "bank" ? tr("Bank", "بینک") : p.method}{p.reference && <span className="num faint"> · {p.reference}</span>}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(p.amount, { decimals: true })}</td></tr>
        ))}</tbody>
      </table></div>
      {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
    </section>
  );
}

function Suppliers() {
  const { tr, lang, can } = useApp();
  const ur = lang === "ur";
  const list = useApi<any[]>("suppliers");
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<any | null>(null);
  const [ledger, setLedger] = useState<any | null>(null);
  return (
    <>
      <div className="row" style={{ marginBottom: 14, justifyContent: "flex-end", gap: 8 }}>
        <ExportMenu path="reports/payables" label={tr("Payables report", "واجبات رپورٹ")} />
        {can("purchase_order") && <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{tr("New supplier", "نیا سپلائر")}</button>}
      </div>
      <div className="g g3">
        {list.data?.map((s) => (
          <div key={s.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row"><span className="avatar" style={{ background: "var(--ins)", color: "var(--in)" }}><Icon name="truck" size={18} /></span>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 800 }}>{ur && s.name_ur ? s.name_ur : s.name}</div><div className="muted num" style={{ fontSize: 12 }}>{s.phone} · {s.payment_terms_days} {tr("days", "دن")}</div></div></div>
            <div className="row" style={{ alignItems: "baseline" }}><span className="muted" style={{ fontSize: 12.5, flex: 1 }}>{tr("We owe", "ہم پر واجب")}</span><span className="num" style={{ fontWeight: 800, fontSize: 18 }}>{rs(s.balance, { decimals: true })}</span></div>
            {s.oldest_days !== null && s.balance > 0 && <div className="faint" style={{ fontSize: 12 }}>{tr("oldest bill", "پرانا بل")} <span className="num">{s.oldest_days}</span> {tr("days", "دن")}</div>}
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" onClick={() => setLedger(s)}>{tr("Ledger", "لیجر")}</button>
              {can("supplier_pay") && s.balance > 0 && <button className="btn sm pri" onClick={() => setPaying(s)}>{tr("Pay on account", "کھاتے میں ادائیگی")}</button>}
            </div>
          </div>
        ))}
      </div>
      {adding && <SupplierForm onClose={() => setAdding(false)} onSaved={() => { setAdding(false); list.reload(); }} />}
      {paying && <PayDialog supplier={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); list.reload(); }} />}
      {ledger && <SupplierLedger s={ledger} onClose={() => setLedger(null)} />}
    </>
  );
}

function SupplierLedger({ s, onClose }: { s: any; onClose: () => void }) {
  const { tr } = useApp();
  const { data } = useApi<any[]>(`suppliers/${s.id}/ledger`);
  return (
    <Modal wide title={`${tr("Supplier ledger", "سپلائر لیجر")} · ${s.name}`} onClose={onClose} footer={<ExportMenu path={`suppliers/${s.id}/ledger`} />}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Date", "تاریخ")}</th><th>{tr("Ref", "حوالہ")}</th><th className="hide-sm">{tr("Details", "تفصیل")}</th><th className="e">{tr("Paid / returned", "ادا / واپس")}</th><th className="e">{tr("Billed", "بل")}</th><th className="e">{tr("Balance", "بیلنس")}</th></tr></thead>
        <tbody>{data?.slice().reverse().map((r) => (
          <tr key={r.id}><td className="num">{date(r.date)}</td><td className="num">{r.source_no || r.entry}</td><td className="hide-sm muted">{r.memo}</td><td className="num e" style={{ color: "var(--ok)" }}>{r.debit ? rs(r.debit) : ""}</td><td className="num e">{r.credit ? rs(r.credit) : ""}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(-r.balance, { decimals: true })}</td></tr>
        ))}</tbody>
      </table></div>
    </Modal>
  );
}

function SupplierForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { tr, can } = useApp();
  const onErr = useErr();
  const [f, setF] = useState({ name: "", name_ur: "", phone: "", address: "", payment_terms_days: "30", opening_balance: "" });
  const save = async () => { try { await api("suppliers", { body: f }); onSaved(); } catch (e) { onErr(e); } };
  return (
    <Modal title={tr("New supplier", "نیا سپلائر")} onClose={onClose} footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!f.name.trim()} onClick={save}>{tr("Save", "محفوظ کریں")}</button></>}>
      <div className="g g2">
        <Field label={tr("Name", "نام")}><input className="input" value={f.name} autoFocus onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => setF({ ...f, name_ur: e.target.value })} /></Field>
        <Field label={tr("Phone", "فون")}><input className="input num" dir="ltr" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label={tr("Payment terms (days)", "ادائیگی مدت (دن)")}><input className="input num" value={f.payment_terms_days} onChange={(e) => setF({ ...f, payment_terms_days: e.target.value.replace(/\D/g, "") })} /></Field>
      </div>
      <Field label={tr("Address", "پتہ")}><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      {can("journals") && <Field label={tr("Opening balance we owe", "ابتدائی واجب رقم")}><MoneyInput value={f.opening_balance} onChange={(v) => setF({ ...f, opening_balance: v })} /></Field>}
    </Modal>
  );
}

function Reorder({ onOrder }: { onOrder: (lines: any[]) => void }) {
  const { tr, lang, can } = useApp();
  const { data, loading } = useApi<any[]>("reorder");
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="row" style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}>
        <div><h2 className="h2">{tr("Items at or below reorder level", "ری آرڈر لیول یا اس سے کم")}</h2><div className="muted" style={{ fontSize: 12.5 }}>{tr("Suggestion = 2 × reorder level − on hand − already on order", "تجویز = 2 × ری آرڈر لیول − موجود − پہلے سے آرڈر شدہ")}</div></div>
        <div className="sp" />
        {can("purchase_order") && !!data?.length && <button className="btn pri" onClick={() => onOrder(data.filter((r) => num(r.suggested_qty) > 0))}>{tr("Create PO from list", "فہرست سے آرڈر بنائیں")}</button>}
      </div>
      {loading && <div style={{ padding: 18 }}><Skeleton h={120} /></div>}
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Item", "آئٹم")}</th><th className="e">{tr("On hand", "موجود")}</th><th className="e">{tr("Reorder at", "ری آرڈر")}</th><th className="e">{tr("On order", "آرڈر میں")}</th><th className="e">{tr("Suggested", "تجویز")}</th></tr></thead>
        <tbody>{data?.map((r) => (
          <tr key={r.sku}><td><div style={{ fontWeight: 600 }}>{lang === "ur" ? r.name_ur : r.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{r.code}</div></td>
            <td className="num e" style={{ color: num(r.on_hand) <= 0 ? "var(--dg)" : "var(--wa)", fontWeight: 700 }}>{fq(r.on_hand)}</td><td className="num e">{fq(r.reorder_level)}</td><td className="num e">{fq(r.incoming)}</td><td className="num e" style={{ fontWeight: 800 }}>{fq(r.suggested_qty)}</td></tr>
        ))}</tbody>
      </table></div>
      {data?.length === 0 && <Empty title={tr("Nothing to reorder", "ری آرڈر کی ضرورت نہیں")} icon="check" />}
    </section>
  );
}

function Returns() {
  const { tr, lang, can, settings, toast } = useApp();
  const onErr = useErr();
  const list = useApi<any>("purchase-returns");
  const sups = useApi<any[]>("suppliers");
  const skus = useSkus();
  const [open, setOpen] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [reason, setReason] = useState("");
  const [loc, setLoc] = useState("");
  const [lines, setLines] = useState<PL[]>([]);
  const locId = loc || String(settings?.locations?.[0]?.id || "");
  const submit = async () => {
    try {
      const r: any = await api("purchase-returns", { body: { supplier, location: locId, reason, lines: lines.map((l) => ({ sku: l.sku.id, qty: l.qty, unit_cost: l.unit_cost })) } });
      toast(`${r.number} · ${rs(r.total)}`, "ok"); setOpen(false); setLines([]); list.reload();
    } catch (e) { onErr(e); }
  };
  return (
    <>
      {can("stock_receive") && <div className="row" style={{ marginBottom: 14, justifyContent: "flex-end" }}><button className="btn pri" onClick={() => setOpen(true)}><Icon name="return" size={16} />{tr("Return goods to supplier", "سپلائر کو مال واپس")}</button></div>}
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Return", "واپسی")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Supplier", "سپلائر")}</th><th>{tr("Reason", "وجہ")}</th><th className="e">{tr("Credit", "کریڈٹ")}</th></tr></thead>
          <tbody>{list.data?.results.map((r: any) => <tr key={r.id}><th scope="row" className="num">{r.number}</th><td className="num">{date(r.date)}</td><td>{r.supplier_name}</td><td className="muted">{r.reason}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(r.total, { decimals: true })}</td></tr>)}</tbody>
        </table></div>
        {list.data?.count === 0 && <Empty title={tr("No returns to suppliers", "سپلائر کو کوئی واپسی نہیں")} icon="return" />}
      </section>
      {open && (
        <Modal wide title={tr("Return goods to supplier", "سپلائر کو مال واپس")} sub={tr("Stock goes down at average cost; the supplier's balance is reduced at the agreed return price.", "اسٹاک اوسط لاگت پر کم؛ سپلائر کا بیلنس طے شدہ قیمت پر کم ہوتا ہے۔")} onClose={() => setOpen(false)}
          footer={<><button className="btn" onClick={() => setOpen(false)}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!supplier || !reason.trim() || !lines.length} onClick={submit}>{tr("Post return", "واپسی پوسٹ کریں")}</button></>}>
          <div className="g g3">
            <Field label={tr("Supplier", "سپلائر")}><select className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}><option value="">—</option>{sups.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label={tr("From location", "مقام")}><select className="input" value={locId} onChange={(e) => setLoc(e.target.value)}>{settings?.locations?.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
            <Field label={tr("Reason", "وجہ")}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("e.g. damaged in delivery", "مثلاً ترسیل میں خراب")} /></Field>
          </div>
          {skus.data && <SkuSearch skus={skus.data.filter((s: any) => num(s.stock?.[locId]) > 0)} showCost onPick={(s) => !lines.some((l) => l.sku.id === s.id) && setLines([...lines, { sku: s, qty: "1", unit_cost: String(s.cost_price ?? "") }])} />}
          <LinesTable lines={lines} setLines={setLines} ur={lang === "ur"} tr={tr} />
        </Modal>
      )}
    </>
  );
}
