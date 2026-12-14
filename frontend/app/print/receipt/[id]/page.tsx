"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { date, qty as fq, rs } from "@/lib/fmt";
import "../../print.css";

const M: Record<string, [string, string]> = {
  cash: ["Cash", "نقد"], bank: ["Bank", "بینک"], card: ["Card", "کارڈ"], jazzcash: ["JazzCash", "جاز کیش"], easypaisa: ["Easypaisa", "ایزی پیسہ"],
};

export default function Page() {
  return <Suspense><Receipt /></Suspense>;
}

function Receipt() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const w = sp.get("w") === "58" ? "58" : "80";
  const lang = (sp.get("lang") || "bi") as "en" | "ur" | "bi";
  const [s, setS] = useState<any>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    Promise.all([api(`sales/${id}`), api("settings")]).then(([a, b]) => { setS(a); setCfg(b); }).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => {
    if (s && cfg) {
      document.title = s.number;
      const t = setTimeout(() => window.print(), 600); // let fonts load first
      return () => clearTimeout(t);
    }
  }, [s, cfg]);

  if (err) return <p style={{ padding: 20, fontFamily: "system-ui" }}>{err}</p>;
  if (!s || !cfg) return <p style={{ padding: 20, fontFamily: "system-ui" }}>Loading…</p>;
  const en = lang !== "ur", ur = lang !== "en";
  const tinted = s.lines.some((l: any) => l.mix_job);
  const L = (e: string, u: string) => (
    <>{en && <span>{e}</span>}{en && ur && " "}{ur && <span className="ur">{u}</span>}</>
  );
  return (
    <>
      <div className="prt-bar">
        <button className="pri" onClick={() => window.print()}>Print · پرنٹ</button>
        <button onClick={() => window.close()}>Close</button>
      </div>
      <div className={`prt w${w}`}>
        <div className="c">
          {cfg.logo && <img src={cfg.logo} alt="" style={{ maxWidth: "60%", maxHeight: 60, filter: "grayscale(1)" }} />}
          {en && <div className="b" style={{ fontSize: "1.35em" }}>{cfg.name_en}</div>}
          {ur && cfg.name_ur && <div className="b ur" style={{ fontSize: "1.25em" }}>{cfg.name_ur}</div>}
          {en && cfg.address_en && <div>{cfg.address_en}</div>}
          {ur && cfg.address_ur && <div className="ur">{cfg.address_ur}</div>}
          {cfg.phone && <div className="num">{cfg.phone}</div>}
          {cfg.tax_id && <div className="num">NTN/STRN {cfg.tax_id}</div>}
        </div>
        <hr />
        <div className="row2"><span>{L("Invoice", "انوائس")}</span><span className="num b">{s.number}</span></div>
        <div className="row2"><span>{L("Date", "تاریخ")}</span><span className="num">{date(s.date, true)}</span></div>
        <div className="row2"><span>{L("Customer", "گاہک")}</span><span>{s.customer_name}</span></div>
        {s.customer_phone && <div className="row2"><span>{L("Phone", "فون")}</span><span className="num">{s.customer_phone}</span></div>}
        <div className="row2"><span>{L("Cashier", "کیشیئر")}</span><span>{s.cashier}</span></div>
        <hr />
        <table>
          <tbody>
            {s.lines.map((l: any) => (
              <tr key={l.id}>
                <td>
                  {en && <div className="b">{l.name_en}</div>}
                  {ur && l.name_ur && <div className="ur">{l.name_ur}</div>}
                  <div className="num">{fq(l.qty)} × {rs(l.unit_price, { decimals: true })}{l.discount ? ` − ${rs(l.discount)}` : ""}{l.mix_job ? ` · ${l.mix_job}` : ""}</div>
                </td>
                <td className="r num b" style={{ whiteSpace: "nowrap" }}>{rs(l.line_total, { decimals: true })}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <hr />
        <table>
          <tbody>
            <tr><td>{L("Subtotal", "ذیلی کل")}</td><td className="r num">{rs(s.subtotal, { decimals: true })}</td></tr>
            {s.discount_total > 0 && <tr><td>{L("Discount", "رعایت")}</td><td className="r num">−{rs(s.discount_total, { decimals: true })}</td></tr>}
            {s.tax_total > 0 && <tr><td>{cfg.tax_label} {s.tax_rate}%</td><td className="r num">{rs(s.tax_total, { decimals: true })}</td></tr>}
            <tr className="tot"><td>{L("TOTAL", "کل رقم")}</td><td className="r num">{rs(s.total, { decimals: true })}</td></tr>
            {s.payments.map((p: any, i: number) => <tr key={i}><td>{L(M[p.method]?.[0] || p.method, M[p.method]?.[1] || p.method)}</td><td className="r num">{rs(p.amount, { decimals: true })}</td></tr>)}
            {s.change_given > 0 && <tr><td>{L("Change", "واپسی")}</td><td className="r num">{rs(s.change_given, { decimals: true })}</td></tr>}
            {s.credit_amount > 0 && <tr><td className="b">{L("On credit (udhaar)", "ادھار")}</td><td className="r num b">{rs(s.credit_amount, { decimals: true })}</td></tr>}
            {s.customer_balance !== undefined && s.customer_balance !== null && <tr><td>{L("Khata balance", "کھاتہ بیلنس")}</td><td className="r num">{rs(s.customer_balance, { decimals: true })}</td></tr>}
          </tbody>
        </table>
        <hr />
        <div className="c" style={{ fontSize: ".92em" }}>
          {en && <div>{cfg.receipt_footer_en || "Thank you for shopping with us."}</div>}
          {ur && <div className="ur">{cfg.receipt_footer_ur || "خریداری کا شکریہ"}</div>}
          {tinted && en && <div style={{ marginTop: "1mm" }}>Tinted paint is not returnable. Shade on screen/card may differ slightly.</div>}
          {tinted && ur && <div className="ur">ٹنٹ شدہ پینٹ واپس نہیں ہوتا۔</div>}
          <div className="num" style={{ marginTop: "2mm", fontSize: ".85em" }}>RangDesk · {s.number}</div>
        </div>
      </div>
    </>
  );
}
