"use client";

import { Fragment, useState } from "react";
import { Icon } from "@/components/Icon";
import { DateRange, ExportMenu } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Meter, PageHead, Seg, Skeleton, methodLabel } from "@/components/ui";
import { useApi, useApp } from "@/lib/app";
import { date, monthStartISO, num, qty as fq, rs, todayISO } from "@/lib/fmt";

type R = "sales" | "pnl" | "bs" | "tb" | "recv" | "pay" | "stock" | "slow" | "exp" | "tax" | "shift";

export default function Reports() {
  const { tr, can } = useApp();
  const all: [R, string, string, string, boolean][] = [
    ["sales", tr("Sales", "فروخت"), tr("By day, category, product, cashier or method", "دن، زمرہ، پروڈکٹ، کیشیئر یا طریقہ"), "trend", can("reports")],
    ["pnl", tr("Profit & loss", "نفع و نقصان"), tr("Revenue, cost of sales, expenses", "آمدنی، لاگت، اخراجات"), "reports", can("reports")],
    ["bs", tr("Balance sheet", "بیلنس شیٹ"), tr("Assets = liabilities + equity", "اثاثے = واجبات + سرمایہ"), "accounts", can("reports")],
    ["tb", tr("Trial balance", "ٹرائل بیلنس"), tr("Every account, debit vs credit", "ہر کھاتہ، نام بمقابلہ جمع"), "check", can("reports")],
    ["recv", tr("Receivables ageing", "وصولی مدت"), tr("Who owes, for how long", "کس پر کتنا اور کب سے"), "khata", can("reports")],
    ["pay", tr("Supplier payables", "سپلائر واجبات"), tr("What we owe suppliers", "سپلائرز کو واجب"), "truck", can("reports") || can("supplier_bills")],
    ["stock", tr("Stock valuation", "اسٹاک مالیت"), tr("Qty × average cost, matched to ledger", "مقدار × اوسط لاگت"), "inventory", can("view_cost")],
    ["slow", tr("Slow-moving stock", "سست اسٹاک"), tr("No sales in N days", "N دن سے فروخت نہیں"), "clock", can("reports_stock")],
    ["exp", tr("Expenses", "اخراجات"), tr("By category", "مد وار"), "wallet", can("reports")],
    ["tax", tr("Tax summary", "ٹیکس خلاصہ"), tr("Configured rate only — not an FBR filing", "صرف ترتیب شدہ شرح — FBR فائلنگ نہیں"), "file", can("reports")],
    ["shift", tr("Shift close", "شفٹ اختتام"), tr("Cash expected vs counted", "متوقع بمقابلہ گنی گئی نقدی"), "cash", true],
  ];
  const items = all.filter((x) => x[4]);
  const [r, setR] = useState<R>(items[0]?.[0] || "shift");
  const [from, setFrom] = useState(monthStartISO());
  const [to, setTo] = useState(todayISO());
  const ranged = ["sales", "pnl", "exp", "tax"].includes(r);
  return (
    <main className="content">
      <PageHead title={tr("Reports", "رپورٹس")} sub={tr("All figures come from posted documents and the ledger. Export to PDF, Excel or CSV.", "تمام اعداد پوسٹ شدہ دستاویزات اور لیجر سے۔ PDF، Excel یا CSV میں ایکسپورٹ کریں۔")}>
        {ranged && <DateRange from={from} to={to} onChange={(a, b) => { setFrom(a); setTo(b); }} />}
      </PageHead>
      <div className="g" style={{ gridTemplateColumns: "260px minmax(0,1fr)", alignItems: "start" }}>
        <nav className="card" style={{ padding: 6, display: "flex", flexDirection: "column" }} aria-label={tr("Reports", "رپورٹس")}>
          {items.map(([k, l, d, ic]) => (
            <button key={k} className="list-item" aria-current={r === k} onClick={() => setR(k)}>
              <span className="avatar" style={{ width: 34, height: 34, background: r === k ? "var(--ac)" : "var(--sf3)", color: r === k ? "#fff" : "var(--mu)" }}><Icon name={ic} size={17} /></span>
              <span style={{ minWidth: 0 }}><span style={{ display: "block", fontWeight: 700, fontSize: 13.5 }}>{l}</span><span className="faint" style={{ fontSize: 11.5 }}>{d}</span></span>
            </button>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}>
          {r === "sales" && <Sales from={from} to={to} />}
          {r === "pnl" && <Pnl from={from} to={to} />}
          {r === "bs" && <BalanceSheet />}
          {r === "tb" && <TrialBalance />}
          {r === "recv" && <Receivables />}
          {r === "pay" && <Payables />}
          {r === "stock" && <StockVal />}
          {r === "slow" && <Slow />}
          {r === "exp" && <Expenses from={from} to={to} />}
          {r === "tax" && <Tax from={from} to={to} />}
          {r === "shift" && <ShiftReport />}
        </div>
      </div>
      <style>{`@container app (max-width:1100px){.rd main .g[style*="260px"]{grid-template-columns:minmax(0,1fr)!important}.rd main nav.card{flex-direction:row!important;overflow-x:auto}.rd main nav.card .list-item{min-width:220px}}`}</style>
    </main>
  );
}

function Card({ title, sub, actions, children }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card" style={{ overflow: "hidden" }}>
      <div className="row" style={{ padding: "16px 18px", borderBottom: "1px solid var(--bd)", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}><h2 className="h2">{title}</h2>{sub && <div className="muted" style={{ fontSize: 12.5 }}>{sub}</div>}</div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Sales({ from, to }: { from: string; to: string }) {
  const { tr, lang } = useApp();
  const ur = lang === "ur";
  const [group, setGroup] = useState("day");
  const path = `reports/sales?from=${from}&to=${to}&group=${group}`;
  const { data, error, loading } = useApi<any>(path);
  const rows: any[] = data?.rows || [];
  const valKey = group === "cashier" ? "total" : group === "method" ? "amount" : "revenue";
  const max = Math.max(1, ...rows.map((x) => num(x[valKey])));
  const s = data?.summary;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <ErrorBox error={error} />
      {s && <div className="g g4 kpis-sm">
        <div className="card kpi"><span className="lbl">{tr("Net sales", "خالص فروخت")}</span><span className="val num">{rs(s.net_revenue)}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Invoices", "انوائس")}</span><span className="val num">{s.invoices}</span><span className="faint" style={{ fontSize: 12 }}>{tr("avg", "اوسط")} {rs(s.avg_bill)}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Discounts given", "دی گئی رعایت")}</span><span className="val num">{rs(s.discounts)}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Returns", "واپسی")}</span><span className="val num">{rs(s.returns)}</span></div>
      </div>}
      <Card title={tr("Sales breakdown", "فروخت کی تفصیل")} sub={<bdi dir="ltr" className="num">{`${date(from)} – ${date(to)}`}</bdi>} actions={<>
        <Seg value={group} onChange={setGroup} label={tr("Group by", "گروپ")} options={[["day", tr("Day", "دن")], ["category", tr("Category", "زمرہ")], ["product", tr("Product", "پروڈکٹ")], ["cashier", tr("Cashier", "کیشیئر")], ["method", tr("Method", "طریقہ")]]} />
        <ExportMenu path={path} /></>}>
        {loading && !data && <div style={{ padding: 18 }}><Skeleton h={200} /></div>}
        <div className="tw"><table className="t">
          <thead><tr><th>{group === "day" ? tr("Date", "تاریخ") : group === "method" ? tr("Method", "طریقہ") : group === "cashier" ? tr("Cashier", "کیشیئر") : group === "product" ? tr("Product", "پروڈکٹ") : tr("Category", "زمرہ")}</th>
            {(group === "day" || group === "cashier") && <th className="e">{tr("Invoices", "انوائس")}</th>}{group === "product" && <th className="e">{tr("Qty", "مقدار")}</th>}
            <th style={{ width: "36%" }} className="hide-sm" /><th className="e">{tr("Amount", "رقم")}</th>{group === "category" && <th className="e hide-sm">{tr("Gross profit", "مجموعی منافع")}</th>}</tr></thead>
          <tbody>{rows.map((x, i) => (
            <tr key={i}>
              <td>{group === "day" ? <span className="num">{date(x.date)}</span> : group === "method" ? methodLabel(x.method, ur) : group === "cashier" ? x.name : <>{ur ? x.name_ur : x.name_en}{x.pack_en && <span className="muted"> · {ur ? x.pack_ur || x.pack_en : x.pack_en}</span>}</>}</td>
              {(group === "day" || group === "cashier") && <td className="num e">{x.invoices}</td>}{group === "product" && <td className="num e">{fq(x.qty)}</td>}
              <td className="hide-sm"><Meter value={num(x[valKey])} max={max} h={6} color={x.method === "udhaar" ? "var(--c2)" : "var(--c1)"} /></td>
              <td className="num e" style={{ fontWeight: 700 }}>{rs(x[valKey])}</td>{group === "category" && <td className="num e hide-sm">{x.profit !== null && x.profit !== undefined ? rs(x.profit) : "—"}</td>}
            </tr>
          ))}</tbody>
        </table></div>
        {data && rows.length === 0 && <Empty title={tr("No sales in this period", "اس مدت میں فروخت نہیں")} />}
      </Card>
    </div>
  );
}

function Line({ label, value, strong, indent, neg }: { label: string; value: any; strong?: boolean; indent?: boolean; neg?: boolean }) {
  return (
    <div className="row" style={{ padding: "9px 18px", borderTop: strong ? "1px solid var(--bd2)" : "1px solid var(--bd)", background: strong ? "var(--sf2)" : undefined }}>
      <span style={{ flex: 1, paddingInlineStart: indent ? 18 : 0, fontWeight: strong ? 800 : 500, color: indent ? "var(--mu)" : undefined }}>{label}</span>
      <span className="num" style={{ fontWeight: strong ? 800 : 600, fontSize: strong ? 15.5 : 13.5, color: num(value) < 0 && strong ? "var(--dg)" : undefined }}>{neg ? (num(value) ? `−${rs(Math.abs(num(value)), { decimals: true })}` : rs(0)) : rs(value, { decimals: true })}</span>
    </div>
  );
}

function Pnl({ from, to }: { from: string; to: string }) {
  const { tr, lang } = useApp();
  const ur = lang === "ur";
  const path = `reports/pnl?from=${from}&to=${to}`;
  const { data: p, error } = useApi<any>(path);
  return (
    <Card title={tr("Profit & loss", "نفع و نقصان")} sub={<bdi dir="ltr" className="num">{`${date(from)} – ${date(to)}`}</bdi>} actions={<ExportMenu path={path} />}>
      <ErrorBox error={error} />
      {!p && !error && <div style={{ padding: 18 }}><Skeleton h={300} /></div>}
      {p && <>
        <Line label={tr("Gross sales", "مجموعی فروخت")} value={p.gross_sales} />
        <Line label={tr("Less: returns", "منفی: واپسی")} value={p.returns} indent neg />
        <Line label={tr("Less: discounts", "منفی: رعایت")} value={p.discounts} indent neg />
        <Line label={tr("Net revenue", "خالص آمدنی")} value={p.net_revenue} strong />
        {p.cost_of_sales.map((c: any) => <Line key={c.code} label={ur && c.name_ur ? c.name_ur : c.name_en} value={c.amount} indent neg />)}
        <Line label={`${tr("Gross profit", "مجموعی منافع")} · ${p.gross_margin}%`} value={p.gross_profit} strong />
        {p.expenses.map((c: any) => <Line key={c.code} label={ur && c.name_ur ? c.name_ur : c.name_en} value={c.amount} indent neg />)}
        <Line label={`${tr("Net profit", "خالص منافع")} · ${p.net_margin}%`} value={p.net_profit} strong />
        <div className="faint" style={{ fontSize: 12, padding: "12px 18px" }}>{tr("Owner drawings are not expenses and do not appear here. Revenue excludes tax collected.", "مالک کی نکاسی خرچ نہیں اور یہاں شامل نہیں۔ آمدنی میں ٹیکس شامل نہیں۔")}</div>
      </>}
    </Card>
  );
}

function BalanceSheet() {
  const { tr, lang } = useApp();
  const ur = lang === "ur";
  const [asOf, setAsOf] = useState(todayISO());
  const { data: b } = useApi<any>(`reports/balance-sheet?as_of=${asOf}`);
  const sec = (t: string, rows: any[], total: number) => (
    <div><div className="field" style={{ padding: "12px 18px 4px" }}>{t}</div>
      {rows.filter((r) => num(r.amount)).map((r) => <div key={r.code} className="row" style={{ padding: "7px 18px", fontSize: 13.5 }}><span className="num faint" style={{ width: 44 }}>{r.code}</span><span style={{ flex: 1 }}>{ur && r.name_ur ? r.name_ur : r.name_en}</span><span className="num">{rs(r.amount, { decimals: true })}</span></div>)}
      <div className="row" style={{ padding: "9px 18px", borderTop: "1px solid var(--bd2)", fontWeight: 800 }}><span style={{ flex: 1 }}>{tr("Total", "کل")}</span><span className="num">{rs(total, { decimals: true })}</span></div></div>
  );
  return (
    <Card title={tr("Balance sheet", "بیلنس شیٹ")} actions={<><input type="date" className="input num" style={{ height: 40, width: 160 }} value={asOf} onChange={(e) => setAsOf(e.target.value)} aria-label={tr("As of", "تک")} />
      {b && <Badge cls={b.balanced ? "b-ok" : "b-dg"}>{b.balanced ? tr("Balanced", "متوازن") : tr("Not balanced", "غیر متوازن")}</Badge>}</>}>
      {!b && <div style={{ padding: 18 }}><Skeleton h={300} /></div>}
      {b && <div className="g g2" style={{ gap: 0 }}>
        <div style={{ borderInlineEnd: "1px solid var(--bd)" }}>{sec(tr("Assets", "اثاثے"), b.assets, b.total_assets)}</div>
        <div>{sec(tr("Liabilities", "واجبات"), b.liabilities, b.total_liabilities)}{sec(tr("Equity", "سرمایہ"), b.equity, b.total_equity)}</div>
      </div>}
    </Card>
  );
}

function TrialBalance() {
  const { tr, lang } = useApp();
  const [asOf, setAsOf] = useState(todayISO());
  const path = `reports/trial-balance?as_of=${asOf}`;
  const { data: t } = useApi<any>(path);
  return (
    <Card title={tr("Trial balance", "ٹرائل بیلنس")} actions={<><input type="date" className="input num" style={{ height: 40, width: 160 }} value={asOf} onChange={(e) => setAsOf(e.target.value)} aria-label={tr("As of", "تک")} />
      {t && <Badge cls={t.balanced ? "b-ok" : "b-dg"}>{t.balanced ? tr("Debits = credits", "نام = جمع") : tr("Out of balance", "غیر متوازن")}</Badge>}<ExportMenu path={path} /></>}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Code", "کوڈ")}</th><th>{tr("Account", "کھاتہ")}</th><th className="e">{tr("Debit", "نام")}</th><th className="e">{tr("Credit", "جمع")}</th></tr></thead>
        <tbody>{t?.rows.map((r: any) => <tr key={r.code}><td className="num">{r.code}</td><td>{lang === "ur" && r.name_ur ? r.name_ur : r.name_en}</td><td className="num e">{num(r.debit) ? rs(r.debit, { decimals: true }) : ""}</td><td className="num e">{num(r.credit) ? rs(r.credit, { decimals: true }) : ""}</td></tr>)}</tbody>
        {t && <tfoot><tr><th colSpan={2}>{tr("Total", "کل")}</th><th className="num e">{rs(t.total_debit, { decimals: true })}</th><th className="num e">{rs(t.total_credit, { decimals: true })}</th></tr></tfoot>}
      </table></div>
    </Card>
  );
}

function Receivables() {
  const { tr, lang } = useApp();
  const { data: r } = useApi<any>("reports/receivables");
  return (
    <Card title={tr("Receivables ageing", "وصولی مدت")} sub={r ? `${tr("Total", "کل")} ${rs(r.total)} · ${tr("overdue", "واجب الادا")} ${rs(r.overdue)}` : ""} actions={<ExportMenu path="reports/receivables" />}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Customer", "گاہک")}</th><th className="e">0–30</th><th className="e">31–60</th><th className="e">61–90</th><th className="e">90+</th><th className="e">{tr("Overdue", "واجب")}</th><th className="e">{tr("Balance", "بیلنس")}</th></tr></thead>
        <tbody>{r?.rows.map((x: any) => (
          <tr key={x.customer}><td><div style={{ fontWeight: 600 }}>{lang === "ur" && x.name_ur ? x.name_ur : x.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{x.phone} · {x.terms}d</div></td>
            {["0_30", "31_60", "61_90", "90_plus"].map((k) => <td key={k} className="num e" style={{ color: num(x[k]) ? (k === "90_plus" ? "var(--dg)" : undefined) : "var(--fa)" }}>{num(x[k]) ? rs(x[k]) : "—"}</td>)}
            <td className="num e" style={{ color: num(x.overdue) ? "var(--dg)" : "var(--fa)", fontWeight: 700 }}>{num(x.overdue) ? rs(x.overdue) : "—"}</td><td className="num e" style={{ fontWeight: 800 }}>{rs(x.balance)}</td></tr>
        ))}</tbody>
        {r && <tfoot><tr><th>{tr("Total", "کل")}</th>{["0_30", "31_60", "61_90", "90_plus"].map((k) => <th key={k} className="num e">{rs(r.buckets[k])}</th>)}<th className="num e">{rs(r.overdue)}</th><th className="num e">{rs(r.total)}</th></tr></tfoot>}
      </table></div>
    </Card>
  );
}

function Payables() {
  const { tr } = useApp();
  const { data: r } = useApi<any>("reports/payables");
  return (
    <Card title={tr("Supplier payables", "سپلائر واجبات")} sub={r ? `${tr("Total", "کل")} ${rs(r.total)} · ${tr("goods received not billed", "بغیر بل وصول شدہ مال")} ${rs(r.unbilled_goods)}` : ""} actions={<ExportMenu path="reports/payables" />}>
      <div className="tw"><table className="t">
        <thead><tr><th>{tr("Supplier", "سپلائر")}</th><th className="e">0–30</th><th className="e">31–60</th><th className="e">61–90</th><th className="e">90+</th><th className="e">{tr("Balance", "بیلنس")}</th></tr></thead>
        <tbody>{r?.rows.map((x: any) => <tr key={x.supplier}><td>{x.name}</td>{["0_30", "31_60", "61_90", "90_plus"].map((k) => <td key={k} className="num e">{num(x[k]) ? rs(x[k]) : "—"}</td>)}<td className="num e" style={{ fontWeight: 800 }}>{rs(x.balance)}</td></tr>)}</tbody>
      </table></div>
    </Card>
  );
}

function StockVal() {
  const { tr } = useApp();
  const { data } = useApi<any>("stock/valuation");
  const ok = data && Math.abs(num(data.total) - num(data.ledger_inventory)) < 0.01;
  return (
    <Card title={tr("Stock valuation", "اسٹاک مالیت")} sub={data ? `${rs(data.total, { decimals: true })} · ${tr("ledger", "لیجر")} ${rs(data.ledger_inventory, { decimals: true })}` : ""} actions={<>{data && <Badge cls={ok ? "b-ok" : "b-dg"}>{ok ? tr("Matches ledger", "لیجر سے مطابق") : tr("Mismatch", "عدم مطابقت")}</Badge>}<ExportMenu path="stock/valuation" /></>}>
      <div className="tw"><table className="t">
        <thead><tr><th>SKU</th><th>{tr("Product", "پروڈکٹ")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Avg cost", "اوسط لاگت")}</th><th className="e">{tr("Value", "مالیت")}</th></tr></thead>
        <tbody>{data?.rows.filter((r: any) => num(r.qty)).map((r: any) => <tr key={r.sku}><td className="num">{r.code}</td><td>{r.name_en}</td><td className="num e">{fq(r.qty)}</td><td className="num e">{rs(r.avg_cost, { decimals: true })}</td><td className="num e" style={{ fontWeight: 700 }}>{rs(r.value, { decimals: true })}</td></tr>)}</tbody>
      </table></div>
    </Card>
  );
}

function Slow() {
  const { tr } = useApp();
  const [days, setDays] = useState("90");
  const path = `reports/slow-moving?days=${days}`;
  const { data } = useApi<any[]>(path);
  return (
    <Card title={tr("Slow-moving stock", "سست اسٹاک")} sub={tr("In stock but not sold in the chosen period", "اسٹاک میں موجود مگر مدت میں فروخت نہیں")} actions={<><Seg value={days} onChange={setDays} label={tr("Days", "دن")} options={[["30", "30"], ["60", "60"], ["90", "90"], ["180", "180"]]} /><ExportMenu path={path} /></>}>
      <div className="tw"><table className="t">
        <thead><tr><th>SKU</th><th>{tr("Product", "پروڈکٹ")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Value at cost", "لاگت پر مالیت")}</th></tr></thead>
        <tbody>{data?.map((r: any) => <tr key={r.sku}><td className="num">{r.code}</td><td>{r.name_en}</td><td className="num e">{fq(r.qty)}</td><td className="num e">{rs(r.value)}</td></tr>)}</tbody>
      </table></div>
      {data?.length === 0 && <Empty title={tr("Everything moved", "سب کچھ بکا")} icon="check" />}
    </Card>
  );
}

function Expenses({ from, to }: { from: string; to: string }) {
  const { tr, lang } = useApp();
  const path = `reports/expenses?from=${from}&to=${to}`;
  const { data } = useApi<any>(path);
  const max = Math.max(1, ...(data?.rows || []).map((r: any) => num(r.amount)));
  return (
    <Card title={tr("Expenses by category", "مد وار اخراجات")} sub={data ? `${tr("Total", "کل")} ${rs(data.total)}` : ""} actions={<ExportMenu path={path} />}>
      <div style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        {data?.rows.map((r: any) => (
          <div key={r.code}><div className="row" style={{ fontSize: 13.5, marginBottom: 4 }}><span className="num faint">{r.code}</span><span style={{ flex: 1, fontWeight: 600 }}>{lang === "ur" && r.name_ur ? r.name_ur : r.name_en}</span><span className="num" style={{ fontWeight: 700 }}>{rs(r.amount)}</span></div>
            <Meter value={num(r.amount)} max={max} color="var(--c4)" h={6} /></div>
        ))}
        {data?.rows.length === 0 && <Empty title={tr("No expenses", "کوئی خرچ نہیں")} />}
      </div>
    </Card>
  );
}

function Tax({ from, to }: { from: string; to: string }) {
  const { tr, settings } = useApp();
  const { data } = useApi<any>(`reports/tax?from=${from}&to=${to}`);
  return (
    <Card title={tr("Tax summary", "ٹیکس خلاصہ")} sub={`${settings?.tax_label || "Tax"} @ ${num(settings?.tax_rate)}%`}>
      {data && <div className="g g2" style={{ padding: 18 }}>
        <div className="card kpi" style={{ boxShadow: "none", background: "var(--sf2)" }}><span className="lbl">{tr("Taxable sales (net)", "قابل ٹیکس فروخت")}</span><span className="val num">{rs(data.taxable_sales, { decimals: true })}</span></div>
        <div className="card kpi" style={{ boxShadow: "none", background: "var(--sf2)" }}><span className="lbl">{tr("Tax collected", "وصول شدہ ٹیکس")}</span><span className="val num">{rs(data.tax_collected, { decimals: true })}</span></div>
      </div>}
      <div className="row" style={{ margin: "0 18px 18px", padding: 12, borderRadius: 12, background: "var(--was)", color: "var(--wa)", fontWeight: 600, fontSize: 13 }}><Icon name="alert" size={17} />{tr("This is an internal summary using the rate set in Settings. It is not an FBR return and RangDesk is not FBR-integrated.", "یہ ترتیبات میں درج شرح پر اندرونی خلاصہ ہے۔ یہ FBR ریٹرن نہیں اور RangDesk کا FBR سے کوئی رابطہ نہیں۔")}</div>
    </Card>
  );
}

function ShiftReport() {
  const { tr, lang } = useApp();
  const [d, setD] = useState(todayISO());
  const { data } = useApi<any>(`reports/shift-close?date=${d}`);
  return (
    <Card title={tr("Shift close", "شفٹ اختتام")} actions={<input type="date" className="input num" style={{ height: 40, width: 160 }} value={d} onChange={(e) => setD(e.target.value)} aria-label={tr("Date", "تاریخ")} />}>
      <div className="g g2" style={{ padding: 18 }}>
        {data?.shifts.map((s: any) => (
          <div key={s.id} className="card pad" style={{ boxShadow: "none", border: "1px solid var(--bd)" }}>
            <div className="row" style={{ marginBottom: 8 }}><b style={{ flex: 1 }}>{s.user}</b>{s.closed_at ? <Badge cls="b-mu">{tr("Closed", "بند")}</Badge> : <Badge cls="b-ok">{tr("Open", "کھلی")}</Badge>}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 3, fontSize: 13 }}>
              <span className="muted">{tr("Invoices", "انوائس")}</span><span className="num">{s.invoices}</span>
              <span className="muted">{tr("Sales", "فروخت")}</span><span className="num">{rs(s.sales_total)}</span>
              {["cash", "bank", "card", "jazzcash", "easypaisa"].map((m) => <Fragment key={m}><span className="muted">{methodLabel(m, lang === "ur")}</span><span className="num">{rs(s.sales_by_method?.[m])}</span></Fragment>)}
              <span className="muted">{tr("Udhaar", "ادھار")}</span><span className="num">{rs(s.credit_sales)}</span>
              <span style={{ fontWeight: 800 }}>{tr("Expected cash", "متوقع نقد")}</span><span className="num" style={{ fontWeight: 800 }}>{rs(s.expected_cash)}</span>
              <span className="muted">{tr("Counted", "گنی")}</span><span className="num">{s.counted_cash !== null ? rs(s.counted_cash) : "—"}</span>
              <span className="muted">{tr("Difference", "فرق")}</span><span className="num" style={{ fontWeight: 700, color: s.difference ? (s.difference > 0 ? "var(--ok)" : "var(--dg)") : undefined }}>{s.difference !== null ? rs(s.difference, { sign: true, decimals: true }) : "—"}</span>
            </div>
          </div>
        ))}
        {data?.shifts.length === 0 && <Empty title={tr("No shifts on this day", "اس دن کوئی شفٹ نہیں")} />}
      </div>
    </Card>
  );
}
