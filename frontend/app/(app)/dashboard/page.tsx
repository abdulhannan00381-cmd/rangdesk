"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Badge, ErrorBox, Meter, Seg, Skeleton, StatusBadge, Swatch, methodLabel } from "@/components/ui";
import { openFile } from "@/lib/api";
import { useApi, useApp } from "@/lib/app";
import { MONTHS_EN, MONTHS_UR, compact, date, num, qty, rs } from "@/lib/fmt";

type Period = "today" | "month" | "year";
type Mode = "sales" | "gross" | "net";
const CAT_COLORS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--fa)"];

export default function Dashboard() {
  const { tr, lang, user, can } = useApp();
  const ur = lang === "ur";
  const [period, setPeriod] = useState<Period>("month");
  const [mode, setMode] = useState<Mode>("sales");
  const { data: d, error, loading, reload } = useApi<any>(`dashboard?period=${period}`);
  const showProfit = can("view_cost");
  const hour = new Date().toLocaleString("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", hour12: false });
  const greet = +hour < 12 ? tr("Good morning", "صبح بخیر") : +hour < 17 ? tr("Good afternoon", "سہ پہر بخیر") : tr("Good evening", "شام بخیر");
  const first = (ur && user?.name_ur ? user.name_ur : user?.name || "").split(" ")[0];
  const pLabel = { today: tr("Today", "آج"), month: tr("This month", "اس ماہ"), year: tr("This year", "اس سال") }[period];
  const cmp = { today: tr("vs yesterday", "کل کے مقابلے"), month: tr("vs same days last month", "پچھلے ماہ کے انہی دنوں سے"), year: tr("vs same period last year", "پچھلے سال کے اسی عرصے سے") }[period];

  return (
    <main className="content">
      <div className="ph">
        <div>
          <h1>{greet}{tr(", ", "، ")}{first}</h1>
          <p><bdi dir="ltr" className="num">{d ? `${date(d.date_from)} – ${date(d.date_to)}` : " "}</bdi> · {tr("Figures come from posted invoices and the ledger.", "اعداد و شمار پوسٹ شدہ انوائس اور لیجر سے ہیں۔")}</p>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <Seg value={period} onChange={setPeriod} label={tr("Period", "مدت")} options={[["today", tr("Today", "آج")], ["month", tr("This month", "اس ماہ")], ["year", tr("This year", "اس سال")]]} />
          {can("reports") && <button className="btn hide-sm" onClick={() => openFile(`reports/pnl?period=${period}&export=pdf`)}><Icon name="download" size={16} />{tr("Export P&L", "P&L ایکسپورٹ")}</button>}
          {can("sell") && <Link className="btn pri" href="/billing"><Icon name="plus" size={16} />{tr("New sale", "نئی فروخت")}</Link>}
        </div>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {!d && loading && <div className="g g4 kpis-sm">{[0, 1, 2, 3].map((i) => <div key={i} className="card kpi"><Skeleton h={14} w="50%" /><Skeleton h={30} w="70%" /><Skeleton h={30} /></div>)}</div>}

      {d && (
        <>
          <div className="g g4 kpis-sm" style={{ marginBottom: 18 }}>
            <Kpi label={tr("Net sales", "خالص فروخت")} value={rs(d.kpis.net_revenue)} delta={d.kpis.delta.net_revenue} cmp={cmp} icon="trend" tint="var(--acs)" color="var(--ac)"
              spark={d.spark.map((x: any) => num(x.revenue))} note={`${d.kpis.invoices} ${tr("invoices", "انوائس")} · ${tr("avg", "اوسط")} ${rs(d.kpis.avg_bill)}`} />
            {showProfit ? (
              <Kpi label={tr("Gross profit", "مجموعی منافع")} value={rs(d.kpis.gross_profit)} delta={d.kpis.delta.gross_profit} cmp={cmp} icon="wallet" tint="var(--was)" color="var(--wa)"
                note={`${tr("margin", "مارجن")} ${num(d.kpis.gross_margin).toFixed(1)}%`} />
            ) : (
              <Kpi label={tr("Credit sales", "ادھار فروخت")} value={rs(d.kpis.credit_sales)} icon="khata" tint="var(--was)" color="var(--wa)" note={pLabel} />
            )}
            <Kpi label={tr("Cash collected", "وصول شدہ رقم")} value={rs(d.kpis.collected)} delta={d.kpis.delta.collected} cmp={cmp} icon="cash" tint="var(--ins)" color="var(--in)"
              note={tr("sales payments + khata receipts", "فروخت کی ادائیگی + کھاتہ وصولی")} />
            <Kpi label={tr("Receivables (khata)", "وصولی طلب (کھاتہ)")} value={rs(d.kpis.receivables)} icon="khata" tint="var(--dgs)" color="var(--dg)"
              note={`${rs(d.kpis.overdue)} ${tr("overdue", "واجب الادا")}`} warn={num(d.kpis.overdue) > 0} />
          </div>

          <div className="g g-main" style={{ marginBottom: 18 }}>
            <MonthChart d={d} mode={mode} setMode={setMode} showProfit={showProfit} />
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <Categories rows={d.categories} />
              <Methods rows={d.methods} />
            </div>
          </div>

          <div className="g g3" style={{ marginBottom: 18 }}>
            <section className="card pad">
              <div className="row" style={{ marginBottom: 10 }}><h2 className="h2">{tr("Best sellers", "سب سے زیادہ فروخت")}</h2><div className="sp" /><span className="faint" style={{ fontSize: 12 }}>{pLabel}</span></div>
              {d.best_sellers.length === 0 && <div className="muted" style={{ fontSize: 13 }}>{tr("No sales in this period yet.", "اس مدت میں ابھی کوئی فروخت نہیں۔")}</div>}
              {d.best_sellers.map((b: any, i: number) => (
                <div key={b.sku} className="row" style={{ padding: "8px 0", borderTop: i ? "1px solid var(--bd)" : 0 }}>
                  <span className="num faint" style={{ width: 18, fontWeight: 800 }}>{i + 1}</span>
                  <Swatch hex={b.swatch} size={26} radius={8} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ur ? b.name_ur : b.name_en}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{ur ? b.pack_ur || b.pack_en : b.pack_en} · <span className="num">{qty(b.qty)}</span> {tr("sold", "فروخت")}</div>
                  </div>
                  <span className="num" style={{ fontWeight: 800 }}>{rs(b.revenue)}</span>
                </div>
              ))}
            </section>
            <section className="card pad">
              <div className="row" style={{ marginBottom: 10 }}><h2 className="h2">{tr("Low stock", "کم اسٹاک")}</h2><div className="sp" /><Link href="/inventory?status=low" className="btn sm">{d.low_stock_count} {tr("items", "آئٹمز")}</Link></div>
              {d.low_stock.length === 0 && <div className="muted" style={{ fontSize: 13 }}>{tr("Everything is above its reorder level.", "سب کچھ ری آرڈر لیول سے اوپر ہے۔")}</div>}
              {d.low_stock.map((s: any, i: number) => (
                <div key={s.sku} className="row" style={{ padding: "8px 0", borderTop: i ? "1px solid var(--bd)" : 0 }}>
                  <Swatch hex={s.swatch} size={26} radius={8} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ur ? s.name_ur : s.name_en}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{ur ? s.pack_ur || s.pack_en : s.pack_en} · {tr("reorder at", "ری آرڈر")} <span className="num">{qty(s.reorder_level)}</span></div>
                  </div>
                  <Badge cls={s.status === "out" ? "b-dg" : "b-wa"}>{s.status === "out" ? tr("Out", "ختم") : <span className="num">{qty(s.qty)}</span>}</Badge>
                </div>
              ))}
            </section>
            <section className="card pad">
              <div className="row" style={{ marginBottom: 12 }}><h2 className="h2">{tr("Receivables by age", "وصولی بلحاظ مدت")}</h2><div className="sp" /><Link href="/khata" className="btn sm">{tr("Khata", "کھاتہ")}</Link></div>
              <Ageing a={d.ageing} />
              <div style={{ marginTop: 14 }}>
                {d.top_debtors.map((c: any) => (
                  <Link key={c.customer} href={`/khata?id=${c.customer}`} className="row" style={{ padding: "7px 0", borderTop: "1px solid var(--bd)" }}>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 600, fontSize: 13.5 }}>{ur && c.name_ur ? c.name_ur : c.name_en}</span>
                    {num(c.overdue) > 0 && <Badge cls="b-dg">{tr("overdue", "واجب")}</Badge>}
                    <span className="num" style={{ fontWeight: 800 }}>{rs(c.balance)}</span>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          <section className="card" style={{ overflow: "hidden" }}>
            <div className="row" style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}><h2 className="h2">{tr("Recent invoices", "حالیہ انوائس")}</h2><div className="sp" /><Link href="/sales" className="btn sm">{tr("All invoices", "تمام انوائس")}</Link></div>
            <div className="tw">
              <table className="t">
                <thead><tr><th scope="col">{tr("Invoice", "انوائس")}</th><th scope="col">{tr("Customer", "گاہک")}</th><th scope="col" className="hide-sm">{tr("Cashier", "کیشیئر")}</th><th scope="col" className="hide-sm">{tr("Time", "وقت")}</th><th scope="col">{tr("Status", "حیثیت")}</th><th scope="col" className="e">{tr("Total", "کل")}</th></tr></thead>
                <tbody>
                  {d.recent.map((s: any) => (
                    <tr key={s.id} className="clickrow" onClick={() => (location.href = `/sales?id=${s.id}`)}>
                      <th scope="row" className="num">{s.number}</th>
                      <td>{s.customer}</td>
                      <td className="hide-sm">{s.cashier}</td>
                      <td className="num hide-sm">{date(s.date, true)}</td>
                      <td><StatusBadge s={s.status} /></td>
                      <td className="num e" style={{ fontWeight: 700 }}>{rs(s.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function Kpi({ label, value, delta, cmp, note, icon, tint, color, spark, warn }: {
  label: string; value: string; delta?: number | null; cmp?: string; note?: string; icon: string; tint: string; color: string; spark?: number[]; warn?: boolean;
}) {
  return (
    <div className="card kpi">
      <span className="ico" style={{ background: tint, color }}><Icon name={icon} size={19} /></span>
      <span className="lbl">{label}</span>
      <span className="val num">{value}</span>
      {delta !== undefined && delta !== null ? (
        <span className={"delta " + (delta >= 0 ? "up" : "down")}><span className="num">{delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(1)}%</span> <span className="faint" style={{ fontWeight: 600 }}>{cmp}</span></span>
      ) : (
        <span className="delta faint" style={{ fontWeight: 600, color: warn ? "var(--dg)" : undefined }}>{note}</span>
      )}
      {delta !== undefined && delta !== null && note && <span className="faint" style={{ fontSize: 12 }}>{note}</span>}
      {spark && spark.length > 1 && <Spark data={spark} color={color} />}
    </div>
  );
}

function Spark({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 1);
  const w = 200, h = 34;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - 2 - (v / max) * (h - 6)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: "100%", height: 34, marginTop: 4 }} aria-hidden="true">
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill={color} opacity=".1" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

function MonthChart({ d, mode, setMode, showProfit }: { d: any; mode: Mode; setMode: (m: Mode) => void; showProfit: boolean }) {
  const { tr, lang } = useApp();
  const months = lang === "ur" ? MONTHS_UR : MONTHS_EN;
  const series = d.months as any[];
  const curMonth = new Date().getMonth();
  const vals = series.map((m) => mode === "sales" ? [num(m.revenue), num(m.collected)] : [num(mode === "gross" ? m.gross_profit : m.net_profit)]);
  const max = Math.max(1, ...vals.flat());
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const total = (k: string) => series.reduce((a, m) => a + num(m[k]), 0);
  const [table, setTable] = useState(false);
  return (
    <section className="card pad">
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 6 }}>
        <div>
          <h2 className="h2">{tr("Monthly performance", "ماہانہ کارکردگی")} <span className="num faint" style={{ fontWeight: 700 }}>{d.year}</span></h2>
          <div className="muted" style={{ fontSize: 12.5 }}>
            {mode === "sales" ? tr("Net sales vs money actually collected", "خالص فروخت بمقابلہ اصل وصول شدہ رقم") : mode === "gross" ? tr("Net sales minus cost of goods", "خالص فروخت منفی مال کی لاگت") : tr("Gross profit minus expenses", "مجموعی منافع منفی اخراجات")}
          </div>
        </div>
        <div className="sp" />
        {showProfit && <div className="seg" role="group" aria-label={tr("Chart", "چارٹ")}>
          {([["sales", tr("Sales", "فروخت")], ["gross", tr("Gross profit", "مجموعی منافع")], ["net", tr("Net earnings", "خالص آمدنی")]] as [Mode, string][]).map(([k, l]) =>
            <button key={k} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}
        </div>}
        <button className="btn sm" onClick={() => setTable((t) => !t)} aria-pressed={table}>{table ? tr("Chart", "چارٹ") : tr("Table", "جدول")}</button>
      </div>
      <div className="legend" style={{ margin: "10px 0 6px" }}>
        {mode === "sales" ? (
          <>
            <span><i style={{ background: "var(--c1)" }} />{tr("Net sales", "خالص فروخت")} <b className="num" style={{ color: "var(--tx)" }}>{rs(total("revenue"))}</b></span>
            <span><i style={{ background: "var(--c2)" }} />{tr("Collected", "وصولی")} <b className="num" style={{ color: "var(--tx)" }}>{rs(total("collected"))}</b></span>
          </>
        ) : (
          <span><i style={{ background: mode === "gross" ? "var(--c3)" : "var(--c1)" }} />{mode === "gross" ? tr("Gross profit", "مجموعی منافع") : tr("Net earnings", "خالص آمدنی")} <b className="num" style={{ color: "var(--tx)" }}>{rs(total(mode === "gross" ? "gross_profit" : "net_profit"))}</b></span>
        )}
      </div>
      {table ? (
        <div className="tw"><table className="t" style={{ fontSize: 12.5 }}>
          <thead><tr><th>{tr("Month", "مہینہ")}</th><th className="e">{tr("Net sales", "فروخت")}</th><th className="e">{tr("Collected", "وصولی")}</th>{showProfit && <><th className="e">{tr("Gross profit", "مجموعی منافع")}</th><th className="e">{tr("Expenses", "اخراجات")}</th><th className="e">{tr("Net", "خالص")}</th></>}</tr></thead>
          <tbody>{series.map((m, i) => <tr key={i}><th scope="row">{months[i]}</th><td className="num e">{rs(m.revenue)}</td><td className="num e">{rs(m.collected)}</td>
            {showProfit && <><td className="num e">{rs(m.gross_profit)}</td><td className="num e">{rs(m.expenses)}</td><td className="num e">{rs(m.net_profit)}</td></>}</tr>)}</tbody>
        </table></div>
      ) : (
        <div style={{ display: "flex", gap: 8 }}>
          <div className="num faint" style={{ display: "flex", flexDirection: "column-reverse", justifyContent: "space-between", height: 220, paddingTop: 8, fontSize: 11, textAlign: "end", minWidth: 38 }}>
            {ticks.map((t) => <span key={t} style={{ lineHeight: 1 }}>{compact(t)}</span>)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="bars" role="img" aria-label={tr("Monthly bar chart", "ماہانہ بار چارٹ")} style={{ backgroundImage: `repeating-linear-gradient(to top, var(--grid) 0 1px, transparent 1px ${220 / (ticks.length - 1)}px)` }}>
              {series.map((m, i) => (
                <div className="col" key={i} style={{ opacity: i > curMonth ? 0.35 : 1 }}>
                  <div className="pair">
                    {vals[i].map((v, j) => <span key={j} className="bar" style={{ height: `${Math.max(0, (v / top) * 100)}%`, background: mode === "sales" ? (j ? "var(--c2)" : "var(--c1)") : mode === "gross" ? "var(--c3)" : v < 0 ? "var(--c4)" : "var(--c1)" }} />)}
                  </div>
                  <div className="tip">
                    <div style={{ fontWeight: 800 }}>{months[i]} {d.year}</div>
                    {mode === "sales" ? (<><div className="num">{tr("Sales", "فروخت")}: {rs(m.revenue)}</div><div className="num">{tr("Collected", "وصولی")}: {rs(m.collected)}</div><div className="num">{m.invoices} {tr("invoices", "انوائس")}</div></>)
                      : (<div className="num">{rs(vals[i][0])}</div>)}
                  </div>
                </div>
              ))}
            </div>
            <div className="xl">{months.map((m) => <span key={m}>{m.slice(0, lang === "ur" ? 6 : 3)}</span>)}</div>
          </div>
        </div>
      )}
      <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>{tr("Collected can differ from sales: udhaar is sold now and collected later. Future months are dimmed.", "وصولی فروخت سے مختلف ہو سکتی ہے: ادھار ابھی بکتا ہے اور بعد میں وصول ہوتا ہے۔")}</div>
    </section>
  );
}

function niceStep(max: number) {
  const raw = max / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function Categories({ rows }: { rows: any[] }) {
  const { tr, lang } = useApp();
  const total = rows.reduce((a, r) => a + num(r.revenue), 0);
  const top = rows.slice(0, 4);
  const other = rows.slice(4).reduce((a, r) => a + num(r.revenue), 0);
  const items = [...top.map((r) => ({ name: lang === "ur" ? r.name_ur : r.name_en, v: num(r.revenue) })), ...(other ? [{ name: tr("Other", "دیگر"), v: other }] : [])];
  return (
    <section className="card pad">
      <h2 className="h2" style={{ marginBottom: 12 }}>{tr("Sales by category", "زمرہ وار فروخت")}</h2>
      {total === 0 ? <div className="muted" style={{ fontSize: 13 }}>{tr("No sales yet.", "ابھی کوئی فروخت نہیں۔")}</div> : (
        <>
          <div style={{ display: "flex", height: 14, borderRadius: 99, overflow: "hidden", gap: 2, marginBottom: 12 }} role="img" aria-label={tr("Category split", "زمرہ تقسیم")}>
            {items.map((it, i) => <span key={i} style={{ width: `${(it.v / total) * 100}%`, background: CAT_COLORS[i] }} title={it.name} />)}
          </div>
          {items.map((it, i) => (
            <div key={i} className="row" style={{ padding: "5px 0", fontSize: 13 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: CAT_COLORS[i] }} />
              <span style={{ flex: 1 }}>{it.name}</span>
              <span className="num muted">{((it.v / total) * 100).toFixed(0)}%</span>
              <span className="num" style={{ fontWeight: 700, minWidth: 96, textAlign: "end" }}>{rs(it.v)}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );
}

function Methods({ rows }: { rows: any[] }) {
  const { tr, lang } = useApp();
  const max = Math.max(1, ...rows.map((r) => num(r.amount)));
  return (
    <section className="card pad">
      <h2 className="h2" style={{ marginBottom: 12 }}>{tr("Money in by method", "طریقہ وار وصولی")}</h2>
      {rows.map((r) => (
        <div key={r.method} style={{ padding: "5px 0" }}>
          <div className="row" style={{ fontSize: 13, marginBottom: 4 }}><span style={{ flex: 1, fontWeight: 600 }}>{methodLabel(r.method, lang === "ur")}</span><span className="num" style={{ fontWeight: 700 }}>{rs(r.amount)}</span></div>
          <Meter value={num(r.amount)} max={max} color={r.method === "udhaar" ? "var(--c2)" : "var(--c1)"} h={6} />
        </div>
      ))}
      <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>{tr("Udhaar is credit given, not money received.", "ادھار دیا گیا قرض ہے، وصول شدہ رقم نہیں۔")}</div>
    </section>
  );
}

function Ageing({ a }: { a: Record<string, number> }) {
  const { tr } = useApp();
  const keys: [string, string, string, string][] = [["0_30", "0–30 days", "0–30 دن", "var(--c1)"], ["31_60", "31–60", "31–60", "var(--c2)"], ["61_90", "61–90", "61–90", "var(--c4)"], ["90_plus", "90+", "90+", "var(--dg)"]];
  const total = keys.reduce((s, k) => s + num(a[k[0]]), 0);
  return (
    <div>
      <div style={{ display: "flex", height: 12, borderRadius: 99, overflow: "hidden", gap: 2, marginBottom: 10, background: "var(--sf3)" }}>
        {total > 0 && keys.map((k) => <span key={k[0]} style={{ width: `${(num(a[k[0]]) / total) * 100}%`, background: k[3] }} />)}
      </div>
      <div className="g g2" style={{ gap: 8, gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
        {keys.map((k) => (
          <div key={k[0]} style={{ fontSize: 12 }}>
            <div className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: k[3] }} /><span className="muted">{tr(k[1], k[2])}</span></div>
            <div className="num" style={{ fontWeight: 800, fontSize: 14 }}>{rs(a[k[0]])}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
