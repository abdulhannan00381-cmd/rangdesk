"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { ExportMenu, Field, MoneyInput, Pager, SkuSearch, skuLabel, useSkus } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Modal, PageHead, ProductArt, Skeleton, Swatch, Tabs, useDebounced } from "@/components/ui";
import { api } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, qty as fq, rs } from "@/lib/fmt";

type Tab = "products" | "movements" | "counts" | "transfers" | "valuation";

export default function Page() {
  return <Suspense><Inventory /></Suspense>;
}

function Inventory() {
  const { tr, can } = useApp();
  const sp = useSearchParams();
  const [tab, setTab] = useState<Tab>("products");
  const opts: [Tab, string][] = [["products", tr("Products & stock", "پروڈکٹس اور اسٹاک")], ["movements", tr("Stock movements", "اسٹاک نقل و حرکت")],
    ["counts", tr("Stock counts", "اسٹاک گنتی")], ["transfers", tr("Shop ↔ godown", "دکان ↔ گودام")]];
  if (can("view_cost")) opts.push(["valuation", tr("Valuation", "مالیت")]);
  return (
    <main className="content">
      <PageHead title={tr("Inventory", "اسٹاک")} sub={tr("Every change is a recorded movement: sales, receipts, returns, mixes, damage, counts and transfers.", "ہر تبدیلی ریکارڈ ہوتی ہے: فروخت، وصولی، واپسی، مکس، نقصان، گنتی اور منتقلی۔")} />
      <Tabs value={tab} onChange={setTab} options={opts} />
      <div style={{ marginTop: 18 }}>
        {tab === "products" && <Products initialStatus={sp.get("status") || ""} openSku={sp.get("sku") ? +sp.get("sku")! : null} />}
        {tab === "movements" && <Movements />}
        {tab === "counts" && <Counts />}
        {tab === "transfers" && <Transfers />}
        {tab === "valuation" && <Valuation />}
      </div>
    </main>
  );
}

function stockBadge(s: any, tr: (a: string, b: string) => string) {
  if (s.on_hand <= 0) return <Badge cls="b-dg">{tr("Out", "ختم")}</Badge>;
  if (s.reorder_level && s.on_hand <= s.reorder_level) return <Badge cls="b-wa">{tr("Low", "کم")}</Badge>;
  return <Badge cls="b-ok">{tr("OK", "ٹھیک")}</Badge>;
}

function Products({ initialStatus, openSku }: { initialStatus: string; openSku: number | null }) {
  const { tr, lang, can, settings } = useApp();
  const ur = lang === "ur";
  const router = useRouter();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const cats = useApi<any[]>("categories");
  const path = `skus?search=${encodeURIComponent(dq)}&category=${cat}&status=${status}`;
  const list = useApi<any[]>(path);
  const [edit, setEdit] = useState<any | null>(null);
  const [adjust, setAdjust] = useState<any | null>(null);
  const locs = settings?.locations || [];
  const shop = locs.find((l) => l.kind === "shop");
  const godown = locs.find((l) => l.kind === "godown");
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 14 }}>
        <label className="search" style={{ background: "var(--sf)", flex: "1 1 260px" }}><Icon name="search" style={{ color: "var(--mu)" }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Name, SKU, barcode, shade…", "نام، SKU، بارکوڈ، شیڈ…")} aria-label={tr("Search", "تلاش")} /></label>
        <select className="input" style={{ width: 180, height: 40 }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label={tr("Category", "زمرہ")}>
          <option value="">{tr("All categories", "تمام زمرے")}</option>
          {cats.data?.map((c) => <option key={c.id} value={c.id}>{ur ? c.name_ur : c.name_en} ({c.count})</option>)}
        </select>
        <div className="seg" role="group" aria-label={tr("Stock status", "اسٹاک حیثیت")}>
          {[["", tr("All", "تمام")], ["low", tr("Low", "کم")], ["out", tr("Out", "ختم")]].map(([v, l]) => <button key={v} aria-pressed={status === v} onClick={() => setStatus(v)}>{l}</button>)}
        </div>
        <ExportMenu path={path} />
        {can("edit_catalog") && <button className="btn pri" onClick={() => setEdit({})}><Icon name="plus" size={16} />{tr("New product", "نئی پروڈکٹ")}</button>}
      </div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr>
            <th>{tr("Product", "پروڈکٹ")}</th><th className="hide-sm">SKU</th><th className="e">{shop ? (ur ? shop.name_ur || shop.name_en : shop.name_en) : tr("Shop", "دکان")}</th>
            {godown && <th className="e hide-sm">{ur ? godown.name_ur || godown.name_en : godown.name_en}</th>}
            <th className="e hide-sm">{tr("Reorder at", "ری آرڈر")}</th><th>{tr("Status", "حیثیت")}</th><th className="e">{tr("Price", "قیمت")}</th>
            {can("view_cost") && <th className="e hide-md">{tr("Avg cost", "اوسط لاگت")}</th>}<th />
          </tr></thead>
          <tbody>
            {list.loading && !list.data && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={9}><Skeleton h={16} /></td></tr>)}
            {list.data?.map((s) => (
              <tr key={s.id} aria-selected={openSku === s.id}>
                <td><div className="row" style={{ gap: 10 }}><Swatch hex={s.swatch} size={26} radius={8} /><div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{ur ? s.name_ur : s.name_en} {s.is_favorite && <Icon name="star" size={12} style={{ color: "#E0A23A" }} />}</div>
                  <div className="muted" style={{ fontSize: 12 }}>{[ur ? s.shade_ur || s.shade_en : s.shade_en, ur ? s.pack_ur || s.pack_en : s.pack_en, s.brand === "Generic (demo)" ? tr("Generic", "عام") : s.brand].filter(Boolean).join(" · ")}</div>
                </div></div></td>
                <td className="num hide-sm">{s.sku}<div className="faint" style={{ fontSize: 11 }}>{s.barcode}</div></td>
                <td className="num e" style={{ fontWeight: 700 }}>{fq(s.stock?.[String(shop?.id)] || 0)}</td>
                {godown && <td className="num e hide-sm">{fq(s.stock?.[String(godown.id)] || 0)}</td>}
                <td className="num e hide-sm muted">{fq(s.reorder_level)}</td>
                <td>{stockBadge(s, tr)}</td>
                <td className="num e">{rs(s.price)}</td>
                {can("view_cost") && <td className="num e hide-md muted">{rs(s.avg_cost, { decimals: true })}</td>}
                <td className="e" style={{ whiteSpace: "nowrap" }}>
                  {can("stock_adjust") && <button className="btn sm ghost" onClick={() => setAdjust(s)}>{tr("Adjust", "ایڈجسٹ")}</button>}
                  {can("edit_catalog") && <button className="btn sm icon ghost" aria-label={tr("Edit", "ترمیم")} onClick={() => setEdit(s)}><Icon name="edit" size={15} /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {list.data?.length === 0 && <Empty title={tr("No products match", "کوئی پروڈکٹ نہیں ملی")} />}
      </section>
      <p className="faint" style={{ fontSize: 12, marginTop: 10 }}>{tr("Demo prices are illustrative only and are not verified market prices. Set your own prices before real use.", "ڈیمو قیمتیں صرف مثال ہیں، تصدیق شدہ مارکیٹ قیمتیں نہیں۔ اصل استعمال سے پہلے اپنی قیمتیں درج کریں۔")}</p>
      {edit && <SkuForm s={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
      {adjust && <AdjustDialog s={adjust} onClose={() => setAdjust(null)} onDone={() => { setAdjust(null); list.reload(); router.replace("/inventory"); }} />}
    </>
  );
}

function SkuForm({ s, onClose, onSaved }: { s: any | null; onClose: () => void; onSaved: () => void }) {
  const { tr, lang, can } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const cats = useApi<any[]>("categories");
  const brands = useApi<any[]>("brands");
  const all = useSkus();
  const products = useMemo(() => Array.from(new Map((all.data || []).map((x: any) => [x.product, x])).values()), [all.data]);
  const [mode, setMode] = useState<"existing" | "new">(s ? "existing" : "existing");
  const [f, setF] = useState<any>({
    product: s?.product || "", name_en: s?.name_en || "", name_ur: s?.name_ur || "", category: s?.category || "", brand: "", kind: s?.kind || "paint", illustration: s?.illustration || "can",
    sku: s?.sku || "", barcode: s?.barcode || "", shade_en: s?.shade_en || "", shade_ur: s?.shade_ur || "", shade_code: s?.shade_code || "", swatch: s?.swatch || "",
    pack_en: s?.pack_en || "", pack_ur: s?.pack_ur || "", pack_size: s?.pack_size ?? "", pack_unit: s?.pack_unit || "L", price: s?.price ?? "", painter_price: s?.painter_price ?? "",
    contractor_price: s?.contractor_price ?? "", cost_price: s?.cost_price ?? "", reorder_level: s?.reorder_level ?? "", is_favorite: !!s?.is_favorite, is_active: s ? s.is_active : true,
  });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body: any = { ...f };
      if (!can("edit_cost")) delete body.cost_price;
      if (s) { delete body.product; delete body.category; delete body.brand; delete body.kind; delete body.illustration; }
      else if (mode === "existing") { delete body.name_en; delete body.name_ur; delete body.category; delete body.brand; } else delete body.product;
      await api(s ? `skus/${s.id}` : "skus", { method: s ? "PATCH" : "POST", body });
      onSaved();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal wide title={s ? `${tr("Edit", "ترمیم")} ${s.sku}` : tr("New product / pack", "نئی پروڈکٹ / پیک")} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={busy} onClick={save}>{tr("Save", "محفوظ کریں")}</button></>}>
      {!s && <div className="seg"><button aria-pressed={mode === "existing"} onClick={() => setMode("existing")}>{tr("New shade/pack of existing product", "موجودہ پروڈکٹ کا نیا شیڈ/پیک")}</button><button aria-pressed={mode === "new"} onClick={() => setMode("new")}>{tr("Brand-new product", "بالکل نئی پروڈکٹ")}</button></div>}
      <div className="g g3">
        {!s && mode === "existing" && <Field label={tr("Product", "پروڈکٹ")} style={{ gridColumn: "span 2" }}>
          <select className="input" value={f.product} onChange={(e) => set("product", e.target.value)}><option value="">—</option>
            {products.map((p: any) => <option key={p.product} value={p.product}>{ur ? p.name_ur : p.name_en} · {p.brand}</option>)}</select></Field>}
        {(s || mode === "new") && <>
          <Field label={tr("Name (English)", "نام (انگریزی)")}><input className="input" value={f.name_en} onChange={(e) => set("name_en", e.target.value)} /></Field>
          <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => set("name_ur", e.target.value)} /></Field>
        </>}
        {!s && mode === "new" && <>
          <Field label={tr("Category", "زمرہ")}><select className="input" value={f.category} onChange={(e) => set("category", e.target.value)}><option value="">—</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{ur ? c.name_ur : c.name_en}</option>)}</select></Field>
          <Field label={tr("Brand", "برانڈ")}><select className="input" value={f.brand} onChange={(e) => set("brand", e.target.value)}><option value="">—</option>{brands.data?.map((b) => <option key={b.id} value={b.id}>{b.name_en}</option>)}</select></Field>
          <Field label={tr("Type", "قسم")}><select className="input" value={f.kind} onChange={(e) => set("kind", e.target.value)}>
            {[["paint", "Paint"], ["prep", "Primer / putty / prep"], ["solvent", "Thinner / solvent"], ["tint", "Tint colorant"], ["tool", "Tool"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label={tr("Tile picture", "ٹائل تصویر")}><select className="input" value={f.illustration} onChange={(e) => set("illustration", e.target.value)}>{["can", "bag", "bottle", "tool"].map((v) => <option key={v}>{v}</option>)}</select></Field>
        </>}
        <Field label="SKU"><input className="input num" value={f.sku} onChange={(e) => set("sku", e.target.value.toUpperCase())} /></Field>
        <Field label={tr("Barcode", "بارکوڈ")}><input className="input num" value={f.barcode} onChange={(e) => set("barcode", e.target.value)} /></Field>
        <Field label={tr("Shade (English)", "شیڈ (انگریزی)")}><input className="input" value={f.shade_en} onChange={(e) => set("shade_en", e.target.value)} /></Field>
        <Field label={tr("Shade (Urdu)", "شیڈ (اردو)")}><input className="input ur" dir="rtl" value={f.shade_ur} onChange={(e) => set("shade_ur", e.target.value)} /></Field>
        <Field label={tr("Shade code", "شیڈ کوڈ")} hint={tr("Only codes you have verified.", "صرف تصدیق شدہ کوڈ۔")}><input className="input num" value={f.shade_code} onChange={(e) => set("shade_code", e.target.value)} /></Field>
        <Field label={tr("Screen swatch", "اسکرین رنگ")}><div className="row" style={{ gap: 8 }}><input type="color" value={f.swatch || "#cccccc"} onChange={(e) => set("swatch", e.target.value)} style={{ width: 46, height: 46, border: 0, background: "none" }} aria-label="swatch" /><input className="input num" value={f.swatch} onChange={(e) => set("swatch", e.target.value)} /></div></Field>
        <Field label={tr("Pack label", "پیک لیبل")}><input className="input" value={f.pack_en} onChange={(e) => set("pack_en", e.target.value)} placeholder="Gallon (3.64 L)" /></Field>
        <Field label={tr("Pack label (Urdu)", "پیک لیبل (اردو)")}><input className="input ur" dir="rtl" value={f.pack_ur} onChange={(e) => set("pack_ur", e.target.value)} /></Field>
        <Field label={tr("Size & unit", "سائز اور اکائی")}><div className="row" style={{ gap: 6 }}><input className="input num" inputMode="decimal" value={f.pack_size} onChange={(e) => set("pack_size", e.target.value)} />
          <select className="input" style={{ width: 90 }} value={f.pack_unit} onChange={(e) => set("pack_unit", e.target.value)}>{["L", "ml", "kg", "g", "pc"].map((u) => <option key={u}>{u}</option>)}</select></div></Field>
        <Field label={tr("Retail price", "ریٹیل قیمت")}><MoneyInput value={String(f.price)} onChange={(v) => set("price", v)} /></Field>
        <Field label={tr("Painter rate", "پینٹر ریٹ")}><MoneyInput value={String(f.painter_price ?? "")} onChange={(v) => set("painter_price", v)} /></Field>
        <Field label={tr("Contractor rate", "ٹھیکیدار ریٹ")}><MoneyInput value={String(f.contractor_price ?? "")} onChange={(v) => set("contractor_price", v)} /></Field>
        {can("edit_cost") && <Field label={tr("Last cost price", "آخری قیمت خرید")} hint={tr("Average cost updates from receipts.", "اوسط لاگت وصولی سے بدلتی ہے۔")}><MoneyInput value={String(f.cost_price ?? "")} onChange={(v) => set("cost_price", v)} /></Field>}
        <Field label={tr("Reorder level", "ری آرڈر لیول")}><input className="input num" inputMode="decimal" value={f.reorder_level} onChange={(e) => set("reorder_level", e.target.value)} /></Field>
      </div>
      <div className="row" style={{ gap: 18, flexWrap: "wrap" }}>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={f.is_favorite} onChange={(e) => set("is_favorite", e.target.checked)} />{tr("Show in POS favourites", "POS پسندیدہ میں دکھائیں")}</label>
        <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={f.is_active} onChange={(e) => set("is_active", e.target.checked)} />{tr("Active (sellable)", "فعال (قابل فروخت)")}</label>
        <span style={{ marginInlineStart: "auto" }}><ProductArt kind={f.illustration} hex={f.swatch || undefined} size={46} /></span>
      </div>
    </Modal>
  );
}

function AdjustDialog({ s, onClose, onDone }: { s: any; onClose: () => void; onDone: () => void }) {
  const { tr, lang, settings, toast } = useApp();
  const onErr = useErr();
  const [kind, setKind] = useState("damage");
  const [dir, setDir] = useState<"-" | "+">("-");
  const [qty, setQty] = useState("1");
  const [reason, setReason] = useState("");
  const [loc, setLoc] = useState(String(settings?.locations?.find((l) => l.kind === "shop")?.id || ""));
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api("stock/adjust", { body: { sku: s.id, location: loc, qty: (kind === "damage" || dir === "-" ? "-" : "") + qty, kind, reason } });
      toast(tr("Stock adjusted and posted to the books", "اسٹاک ایڈجسٹ اور کھاتوں میں درج"), "ok");
      onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal title={tr("Adjust stock", "اسٹاک ایڈجسٹ کریں")} sub={`${skuLabel(s, lang === "ur")} · ${s.sku}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!reason.trim() || num(qty) <= 0 || busy} onClick={submit}>{tr("Post adjustment", "ایڈجسٹمنٹ پوسٹ کریں")}</button></>}>
      <div className="seg"><button aria-pressed={kind === "damage"} onClick={() => setKind("damage")}>{tr("Damage / leakage", "نقصان / لیکیج")}</button><button aria-pressed={kind === "adjustment"} onClick={() => setKind("adjustment")}>{tr("Correction", "درستگی")}</button></div>
      {kind === "adjustment" && <div className="seg"><button aria-pressed={dir === "-"} onClick={() => setDir("-")}>{tr("Remove", "کم کریں")}</button><button aria-pressed={dir === "+"} onClick={() => setDir("+")}>{tr("Add", "بڑھائیں")}</button></div>}
      <div className="g g2">
        <Field label={tr("Quantity", "مقدار")}><input className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value.replace(/[^\d.]/g, ""))} /></Field>
        <Field label={tr("Location", "مقام")}><select className="input" value={loc} onChange={(e) => setLoc(e.target.value)}>{settings?.locations?.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
      </div>
      <Field label={tr("Reason (required)", "وجہ (ضروری)")}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("e.g. dented tin, lid leaking", "مثلاً ڈبہ پچکا، ڈھکن سے رساؤ")} /></Field>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Valued at average cost and posted to Stock loss / Inventory. It is logged in the audit trail.", "اوسط لاگت پر نقصان/اسٹاک میں درج اور آڈٹ میں محفوظ۔")}</div>
    </Modal>
  );
}

const KIND: Record<string, [string, string, string]> = {
  sale: ["b-ac", "Sale", "فروخت"], sale_return: ["b-in", "Return", "واپسی"], receipt: ["b-ok", "Received", "وصول"], purchase_return: ["b-wa", "To supplier", "سپلائر کو"],
  damage: ["b-dg", "Damage", "نقصان"], adjustment: ["b-wa", "Adjustment", "ایڈجسٹمنٹ"], count: ["b-in", "Count", "گنتی"], transfer_in: ["b-mu", "Transfer in", "منتقلی آمد"],
  transfer_out: ["b-mu", "Transfer out", "منتقلی روانگی"], mix_consume: ["b-ac", "Used in mix", "مکس میں"], mix_output: ["b-ac", "Mix output", "مکس تیار"],
  decant: ["b-mu", "Opened (loose)", "کھلا"], opening: ["b-mu", "Opening", "ابتدائی"],
};

function Movements() {
  const { tr, lang } = useApp();
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const path = `stock/movements?search=${encodeURIComponent(dq)}&kind=${kind}`;
  const { data, error } = useApi<any>(`${path}&page=${page}`);
  return (
    <>
      <div className="row" style={{ flexWrap: "wrap", marginBottom: 14 }}>
        <label className="search" style={{ background: "var(--sf)", flex: "1 1 260px" }}><Icon name="search" style={{ color: "var(--mu)" }} />
          <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder={tr("SKU, product or reference", "SKU، پروڈکٹ یا حوالہ")} aria-label={tr("Search", "تلاش")} /></label>
        <select className="input" style={{ width: 190, height: 40 }} value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }}>
          <option value="">{tr("All movement types", "تمام اقسام")}</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{tr(v[1], v[2])}</option>)}
        </select>
        <ExportMenu path={path} />
      </div>
      <ErrorBox error={error} />
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("When", "کب")}</th><th>{tr("Product", "پروڈکٹ")}</th><th>{tr("Type", "قسم")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e hide-sm">{tr("Balance", "بیلنس")}</th><th className="hide-sm">{tr("Ref", "حوالہ")}</th><th className="hide-md">{tr("Location", "مقام")}</th><th className="hide-md">{tr("By", "بذریعہ")}</th></tr></thead>
          <tbody>{data?.results.map((m: any) => (
            <tr key={m.id}><td className="num">{date(m.date, true)}</td>
              <td><div style={{ fontWeight: 600 }}>{lang === "ur" ? m.name_ur : m.name_en}</div><div className="num faint" style={{ fontSize: 11.5 }}>{m.code}{m.reason && ` · ${m.reason}`}</div></td>
              <td><Badge cls={KIND[m.kind]?.[0] || "b-mu"}>{tr(KIND[m.kind]?.[1] || m.kind, KIND[m.kind]?.[2] || m.kind)}</Badge></td>
              <td className="num e" style={{ fontWeight: 700, color: m.qty < 0 ? "var(--dg)" : "var(--ok)" }}>{m.qty > 0 ? "+" : ""}{fq(m.qty)}</td>
              <td className="num e hide-sm">{fq(m.balance_after)}</td><td className="num hide-sm">{m.ref_no}</td><td className="hide-md">{m.location}</td><td className="hide-md muted">{m.user}</td></tr>
          ))}</tbody>
        </table></div>
        {data && <Pager page={page} count={data.count} onPage={setPage} />}
      </section>
    </>
  );
}

function Counts() {
  const { tr, lang, can, settings, toast } = useApp();
  const onErr = useErr();
  const list = useApi<any>("stock/counts");
  const skus = useSkus();
  const [lines, setLines] = useState<{ sku: any; counted: string }[]>([]);
  const [loc, setLoc] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const locId = loc || String(settings?.locations?.find((l) => l.kind === "shop")?.id || "");
  const save = async (post: boolean) => {
    setBusy(true);
    try {
      const r: any = await api("stock/counts", { body: { location: locId, note, post, lines: lines.map((l) => ({ sku: l.sku.id, counted: l.counted })) } });
      toast(`${r.number} ${post ? tr("posted", "پوسٹ") : tr("saved as draft", "مسودہ محفوظ")}`, "ok");
      setLines([]); setNote(""); list.reload(); skus.reload();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  const postDraft = async (id: number) => { try { await api(`stock/counts/${id}/post`, { method: "POST" }); list.reload(); } catch (e) { onErr(e); } };
  return (
    <div className="g g-side" style={{ alignItems: "start" }}>
      {can("stock_adjust") ? (
        <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="h2">{tr("New stock count", "نئی اسٹاک گنتی")}</h2>
          <Field label={tr("Location", "مقام")}><select className="input" value={locId} onChange={(e) => setLoc(e.target.value)}>{settings?.locations?.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
          {skus.data && <SkuSearch skus={skus.data} onPick={(s) => !lines.some((l) => l.sku.id === s.id) && setLines([...lines, { sku: s, counted: "" }])} placeholder={tr("Add item counted…", "گنا گیا آئٹم شامل کریں…")} />}
          {lines.map((l, i) => {
            const sys = num(l.sku.stock?.[locId] || 0);
            const diff = l.counted === "" ? null : num(l.counted) - sys;
            return (
              <div key={l.sku.id} className="row" style={{ gap: 8, padding: "8px 0", borderBottom: "1px solid var(--bd)" }}>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 600, fontSize: 13 }}>{skuLabel(l.sku, lang === "ur")}</div><div className="faint" style={{ fontSize: 11.5 }}>{tr("System", "سسٹم")} <span className="num">{fq(sys)}</span>{diff !== null && diff !== 0 && <span className="num" style={{ color: diff < 0 ? "var(--dg)" : "var(--ok)", fontWeight: 700 }}> · {diff > 0 ? "+" : ""}{fq(diff)}</span>}</div></div>
                <input className="input num" style={{ width: 84, height: 38, textAlign: "end" }} inputMode="decimal" placeholder={tr("count", "گنتی")} value={l.counted} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, counted: e.target.value.replace(/[^\d.]/g, "") } : x)))} />
                <button className="btn sm icon ghost" aria-label={tr("Remove", "ہٹائیں")} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
              </div>
            );
          })}
          <Field label={tr("Note", "نوٹ")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="row"><button className="btn" disabled={!lines.length || busy || lines.some((l) => l.counted === "")} onClick={() => save(false)}>{tr("Save draft", "مسودہ")}</button>
            <button className="btn pri" style={{ flex: 1 }} disabled={!lines.length || busy || lines.some((l) => l.counted === "")} onClick={() => save(true)}>{tr("Post count", "گنتی پوسٹ کریں")}</button></div>
          <div className="faint" style={{ fontSize: 12 }}>{tr("Differences are posted at average cost to stock gain/loss.", "فرق اوسط لاگت پر اسٹاک نفع/نقصان میں درج ہوتا ہے۔")}</div>
        </section>
      ) : <div />}
      <section className="card" style={{ overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}><h2 className="h2">{tr("Count history", "گنتی کی تاریخ")}</h2></div>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("Count", "گنتی")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Location", "مقام")}</th><th className="e">{tr("Items", "آئٹمز")}</th>{can("view_cost") && <th className="e">{tr("Variance", "فرق")}</th>}<th>{tr("Status", "حیثیت")}</th></tr></thead>
          <tbody>{list.data?.results.map((c: any) => (
            <tr key={c.id}><th scope="row" className="num">{c.number}</th><td className="num">{date(c.created_at, true)}</td><td>{c.location}</td><td className="num e">{c.items}</td>
              {can("view_cost") && <td className="num e" style={{ color: c.variance_value < 0 ? "var(--dg)" : undefined }}>{rs(c.variance_value, { sign: true, decimals: true })}</td>}
              <td>{c.status === "posted" ? <Badge cls="b-ok">{tr("Posted", "پوسٹ")}</Badge> : <><Badge cls="b-mu">{tr("Draft", "مسودہ")}</Badge> {can("stock_adjust") && <button className="btn sm" onClick={() => postDraft(c.id)}>{tr("Post", "پوسٹ")}</button>}</>}</td></tr>
          ))}</tbody>
        </table></div>
        {list.data?.count === 0 && <Empty title={tr("No counts yet", "ابھی کوئی گنتی نہیں")} />}
      </section>
    </div>
  );
}

function Transfers() {
  const { tr, lang, can, settings, toast } = useApp();
  const onErr = useErr();
  const list = useApi<any>("stock/transfers");
  const skus = useSkus();
  const locs = settings?.locations || [];
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const f = from || String(locs.find((l) => l.kind === "godown")?.id || "");
  const t = to || String(locs.find((l) => l.kind === "shop")?.id || "");
  const [lines, setLines] = useState<{ sku: any; qty: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r: any = await api("stock/transfers", { body: { from: f, to: t, lines: lines.map((l) => ({ sku: l.sku.id, qty: l.qty })) } });
      toast(`${r.number} ${tr("done", "مکمل")}`, "ok"); setLines([]); list.reload(); skus.reload();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  if (locs.length < 2) return <Empty title={tr("Only one location", "صرف ایک مقام")} sub={tr("Add a godown in Settings to move stock between locations.", "مقامات کے درمیان منتقلی کے لیے ترتیبات میں گودام شامل کریں۔")} />;
  return (
    <div className="g g-side" style={{ alignItems: "start" }}>
      {can("stock_adjust") || can("stock_receive") ? (
        <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <h2 className="h2">{tr("Move stock", "اسٹاک منتقل کریں")}</h2>
          <div className="g g2">
            <Field label={tr("From", "سے")}><select className="input" value={f} onChange={(e) => setFrom(e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
            <Field label={tr("To", "کو")}><select className="input" value={t} onChange={(e) => setTo(e.target.value)}>{locs.map((l) => <option key={l.id} value={l.id}>{l.name_en}</option>)}</select></Field>
          </div>
          {skus.data && <SkuSearch skus={skus.data.filter((s: any) => num(s.stock?.[f]) > 0)} onPick={(s) => !lines.some((l) => l.sku.id === s.id) && setLines([...lines, { sku: s, qty: "1" }])} />}
          {lines.map((l, i) => (
            <div key={l.sku.id} className="row" style={{ gap: 8, padding: "6px 0", borderBottom: "1px solid var(--bd)" }}>
              <div style={{ flex: 1, minWidth: 0, fontSize: 13 }}><b>{skuLabel(l.sku, lang === "ur")}</b><div className="faint">{tr("available", "دستیاب")} <span className="num">{fq(l.sku.stock?.[f] || 0)}</span></div></div>
              <input className="input num" style={{ width: 80, height: 38, textAlign: "end" }} value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value.replace(/[^\d.]/g, "") } : x)))} />
              <button className="btn sm icon ghost" aria-label={tr("Remove", "ہٹائیں")} onClick={() => setLines(lines.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
            </div>
          ))}
          <button className="btn pri" disabled={!lines.length || f === t || busy} onClick={save}>{tr("Transfer", "منتقل کریں")}</button>
          <div className="faint" style={{ fontSize: 12 }}>{tr("Transfers change location only; stock value is unchanged.", "منتقلی صرف مقام بدلتی ہے؛ مالیت وہی رہتی ہے۔")}</div>
        </section>
      ) : <div />}
      <section className="card" style={{ overflow: "hidden" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}><h2 className="h2">{tr("Recent transfers", "حالیہ منتقلیاں")}</h2></div>
        <div className="tw"><table className="t">
          <thead><tr><th>{tr("No.", "نمبر")}</th><th>{tr("Date", "تاریخ")}</th><th>{tr("Route", "راستہ")}</th><th>{tr("Items", "آئٹمز")}</th></tr></thead>
          <tbody>{list.data?.results.map((x: any) => (
            <tr key={x.id}><th scope="row" className="num">{x.number}</th><td className="num">{date(x.date, true)}</td><td>{x.from_name} → {x.to_name}</td>
              <td style={{ fontSize: 12.5 }}>{x.lines.map((l: any) => `${l.name_en} × ${fq(l.qty)}`).join(", ")}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
    </div>
  );
}

function Valuation() {
  const { tr } = useApp();
  const { data, error } = useApi<any>("stock/valuation");
  const ok = data && Math.abs(num(data.total) - num(data.ledger_inventory)) < 0.01;
  return (
    <>
      <ErrorBox error={error} />
      <div className="g g3 kpis-sm" style={{ marginBottom: 18 }}>
        <div className="card kpi"><span className="lbl">{tr("Stock at average cost", "اوسط لاگت پر اسٹاک")}</span><span className="val num">{data ? rs(data.total, { decimals: true }) : "…"}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Inventory account (ledger)", "انوینٹری اکاؤنٹ (لیجر)")}</span><span className="val num">{data ? rs(data.ledger_inventory, { decimals: true }) : "…"}</span></div>
        <div className="card kpi"><span className="lbl">{tr("Reconciliation", "مطابقت")}</span><span className="val" style={{ fontSize: 20, color: ok ? "var(--ok)" : "var(--dg)" }}>{data ? (ok ? tr("✓ Matches to the paisa", "✓ پیسے تک درست") : tr("Difference — check", "فرق — جانچ کریں")) : "…"}</span></div>
      </div>
      <section className="card" style={{ overflow: "hidden" }}>
        <div className="row" style={{ padding: "14px 18px", borderBottom: "1px solid var(--bd)" }}><h2 className="h2">{tr("Valuation by SKU", "SKU وار مالیت")}</h2><div className="sp" /><ExportMenu path="stock/valuation" /></div>
        <div className="tw"><table className="t">
          <thead><tr><th>SKU</th><th>{tr("Product", "پروڈکٹ")}</th><th className="hide-sm">{tr("Category", "زمرہ")}</th><th className="e">{tr("Qty", "مقدار")}</th><th className="e">{tr("Avg cost", "اوسط لاگت")}</th><th className="e">{tr("Value", "مالیت")}</th><th className="e hide-sm">{tr("At retail", "ریٹیل پر")}</th></tr></thead>
          <tbody>{data?.rows.filter((r: any) => num(r.qty) !== 0).map((r: any) => (
            <tr key={r.sku}><td className="num">{r.code}</td><td>{r.name_en}</td><td className="hide-sm muted">{r.category}</td><td className="num e">{fq(r.qty)}</td><td className="num e">{rs(r.avg_cost, { decimals: true })}</td>
              <td className="num e" style={{ fontWeight: 700 }}>{rs(r.value, { decimals: true })}</td><td className="num e hide-sm muted">{rs(r.retail_value)}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
    </>
  );
}
