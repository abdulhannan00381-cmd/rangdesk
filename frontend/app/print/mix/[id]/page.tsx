"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { date, qty as fq } from "@/lib/fmt";
import "../../print.css";

/** Small label for a mixed tin (fits 58 mm or 80 mm roll). */
export default function MixLabel() {
  const { id } = useParams<{ id: string }>();
  const [m, setM] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api(`mix-jobs?page_size=200`).then((r: any) => {
      const x = r.results.find((j: any) => String(j.id) === String(id));
      if (!x) setErr("Mix not found"); else setM(x);
    }).catch((e) => setErr(e.message));
  }, [id]);
  useEffect(() => {
    if (m) { document.title = m.number; const t = setTimeout(() => window.print(), 500); return () => clearTimeout(t); }
  }, [m]);
  if (err) return <p style={{ padding: 20 }}>{err}</p>;
  if (!m) return <p style={{ padding: 20 }}>Loading…</p>;
  return (
    <>
      <div className="prt-bar"><button className="pri" onClick={() => window.print()}>Print label</button><button onClick={() => window.close()}>Close</button></div>
      <div className="prt w58" style={{ border: "1px dashed #999" }}>
        <div className="row2"><span className="b num" style={{ fontSize: "1.3em" }}>{m.number}</span><span className="num">{date(m.date)}</span></div>
        <div className="b" style={{ fontSize: "1.2em", marginTop: "1mm" }}>{m.shade_label}</div>
        {m.recipe && <div className="num">Recipe {m.recipe}</div>}
        <div>{m.base_en} × <span className="num">{fq(m.base_qty)}</span></div>
        <div className="ur">{m.base_ur}</div>
        {m.customer_name && <div>For: {m.customer_name}</div>}
        <hr />
        <table><tbody>{m.lines.map((l: any) => <tr key={l.code}><td>{l.name_en || l.code}</td><td className="r num">{fq(l.ml)} ml</td></tr>)}</tbody></table>
        <hr />
        <div style={{ fontSize: ".85em" }}>Manually tinted · {m.operator}. Shade may vary slightly between batches. Not returnable.</div>
      </div>
    </>
  );
}
