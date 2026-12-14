"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { Field, MoneyInput, Pager, skuLabel, useSkus } from "@/components/pickers";
import { Badge, Empty, ErrorBox, Modal, PageHead, ProductArt, Skeleton, Swatch, Tabs } from "@/components/ui";
import { api, newRef } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { date, num, qty as fq, rs } from "@/lib/fmt";

type Tab = "mix" | "jobs" | "recipes";

const litres = (s: any) => (s.pack_unit === "L" ? num(s.pack_size) : s.pack_unit === "ml" ? num(s.pack_size) / 1000 : 0);

export default function Tinting() {
  const { tr } = useApp();
  const [tab, setTab] = useState<Tab>("mix");
  return (
    <main className="content">
      <PageHead title={tr("Tinting", "ٹنٹنگ")} sub={tr("Manual tinting: the operator enters colorant amounts. No tinting machine is connected.", "دستی ٹنٹنگ: آپریٹر کلرنٹ کی مقدار درج کرتا ہے۔ کوئی ٹنٹنگ مشین منسلک نہیں۔")} />
      <Tabs value={tab} onChange={setTab} options={[["mix", tr("New mix", "نیا مکس")], ["jobs", tr("Mix jobs", "مکس جابز")], ["recipes", tr("Recipes", "ریسیپیز")]]} />
      <div style={{ marginTop: 18 }}>
        {tab === "mix" && <NewMix onDone={() => setTab("jobs")} />}
        {tab === "jobs" && <Jobs />}
        {tab === "recipes" && <Recipes />}
      </div>
    </main>
  );
}

function NewMix({ onDone }: { onDone: () => void }) {
  const { tr, lang, can, settings, toast } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const skus = useSkus();
  const recipes = useApi<any[]>("recipes");
  const custs = useApi<any[]>("customers");
  const [ref, setRef] = useState(() => newRef("mix"));
  const [recipeId, setRecipeId] = useState<number | "">("");
  const [baseId, setBaseId] = useState<number | "">("");
  const [baseQty, setBaseQty] = useState("1");
  const [customer, setCustomer] = useState<number | "">("");
  const [shade, setShade] = useState("");
  const [hex, setHex] = useState("#C9B28A");
  const [ml, setMl] = useState<Record<number, string>>({});
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const shop = String(settings?.locations?.find((l) => l.kind === "shop")?.id || "");
  const colorants = useMemo(() => (skus.data || []).filter((s: any) => s.kind === "tint"), [skus.data]);
  const recipe = (recipes.data || []).find((r) => r.id === recipeId);
  const bases = useMemo(() => (skus.data || []).filter((s: any) => s.kind === "paint" && litres(s) > 0 && (!recipe || s.product === recipe.base_product)), [skus.data, recipe]);
  const base = bases.find((s: any) => s.id === baseId);
  const totalL = base ? litres(base) * num(baseQty) : 0;

  const applyRecipe = (id: number | "") => {
    setRecipeId(id);
    const r = (recipes.data || []).find((x) => x.id === id);
    if (!r) return;
    setShade(r.name_en); if (r.preview_hex) setHex(r.preview_hex); if (r.customer) setCustomer(r.customer);
    const b = (skus.data || []).find((s: any) => s.product === r.base_product && litres(s) > 0 && s.id === baseId) || (skus.data || []).find((s: any) => s.product === r.base_product && litres(s) > 0);
    if (b) { setBaseId(b.id); scale(r, litres(b) * num(baseQty)); }
  };
  const scale = (r: any, L: number) => setMl(Object.fromEntries(r.lines.map((l: any) => [l.colorant, String(Math.round(l.ml_per_litre * L * 10) / 10)])));
  const used = Object.entries(ml).filter(([, v]) => num(v) > 0);
  const submit = async () => {
    setBusy(true);
    try {
      const m: any = await api("mix-jobs", { body: { client_ref: ref, base_sku: baseId, base_qty: baseQty, recipe: recipeId || null, customer: customer || null, shade_label: shade, preview_hex: hex,
        lines: used.map(([c, v]) => ({ colorant: +c, ml: v })), location: shop, price: price || null, note } });
      toast(`${m.number} ${tr("ready to sell at", "فروخت کے لیے تیار")} ${rs(m.price)}`, "ok");
      window.open(`/print/mix/${m.id}`, "_blank", "noopener,width=380,height=560");
      setRef(newRef("mix")); setMl({}); setNote(""); onDone();
    } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  if (!can("tinting")) return <Empty title={tr("Your role cannot post mixes", "آپ کا کردار مکس پوسٹ نہیں کر سکتا")} />;
  return (
    <div className="g g-main" style={{ alignItems: "start" }}>
      <section className="card pad" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="g g2">
          <Field label={tr("Recipe (optional)", "ریسیپی (اختیاری)")}>
            <select className="input" value={recipeId} onChange={(e) => applyRecipe(e.target.value ? +e.target.value : "")}>
              <option value="">{tr("— Free mix / match by eye —", "— آزاد مکس —")}</option>
              {recipes.data?.map((r) => <option key={r.id} value={r.id}>{r.code} v{r.version} · {r.name_en}{r.customer_name && ` · ${r.customer_name}`}</option>)}
            </select>
          </Field>
          <Field label={tr("Customer", "گاہک")}>
            <select className="input" value={customer} onChange={(e) => setCustomer(e.target.value ? +e.target.value : "")}>
              <option value="">{tr("— Walk-in —", "— واک اِن —")}</option>{custs.data?.map((c) => <option key={c.id} value={c.id}>{ur && c.name_ur ? c.name_ur : c.name_en}</option>)}
            </select>
          </Field>
          <Field label={tr("Base paint & pack", "بیس پینٹ اور پیک")}>
            <select className="input" value={baseId} onChange={(e) => { const id = e.target.value ? +e.target.value : ""; setBaseId(id); const b = bases.find((s: any) => s.id === id); if (recipe && b) scale(recipe, litres(b) * num(baseQty)); }}>
              <option value="">—</option>{bases.map((s: any) => <option key={s.id} value={s.id}>{skuLabel(s, ur)} · {fq(s.stock?.[shop] || 0)} {tr("in shop", "دکان میں")}</option>)}
            </select>
          </Field>
          <Field label={tr("Number of tins", "ڈبوں کی تعداد")}><input className="input num" inputMode="numeric" value={baseQty} onChange={(e) => { const v = e.target.value.replace(/\D/g, ""); setBaseQty(v); if (recipe && base) scale(recipe, litres(base) * num(v)); }} /></Field>
          <Field label={tr("Shade name", "شیڈ کا نام")}><input className="input" value={shade} onChange={(e) => setShade(e.target.value)} placeholder={tr("e.g. Mr. Aslam bedroom beige", "مثلاً اسلم صاحب بیڈروم بیج")} /></Field>
          <Field label={tr("Screen preview colour", "اسکرین رنگ")}><div className="row" style={{ gap: 8 }}><input type="color" value={hex} onChange={(e) => setHex(e.target.value)} style={{ width: 46, height: 46, border: 0, background: "none" }} aria-label="preview" /><input className="input num" value={hex} onChange={(e) => setHex(e.target.value)} /></div></Field>
        </div>
        <div>
          <div className="row" style={{ marginBottom: 8 }}><span className="field">{tr("Colorant used (ml, whole batch)", "استعمال شدہ کلرنٹ (ml، پورا بیچ)")}</span><div className="sp" />{recipe && base && <button className="btn sm" onClick={() => scale(recipe, totalL)}><Icon name="refresh" size={14} />{tr("Re-scale from recipe", "ریسیپی سے دوبارہ")}</button>}</div>
          <div className="g g3" style={{ gap: 10 }}>
            {colorants.map((c: any) => (
              <label key={c.id} className="row" style={{ gap: 10, padding: 10, borderRadius: 12, border: "1px solid var(--bd)", background: num(ml[c.id]) > 0 ? "var(--acs)" : "transparent" }}>
                <Swatch hex={c.swatch} size={28} radius={8} />
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5 }}><b>{ur ? c.shade_ur || c.shade_en : c.shade_en || c.name_en}</b><div className="faint num">{c.sku} · {fq(c.stock?.[shop] || 0)} {tr("packs", "پیک")}</div></span>
                <input className="input num" style={{ width: 74, height: 38, textAlign: "end" }} inputMode="decimal" placeholder="ml" value={ml[c.id] || ""} onChange={(e) => setMl({ ...ml, [c.id]: e.target.value.replace(/[^\d.]/g, "") })} aria-label={`${c.shade_en} ml`} />
              </label>
            ))}
          </div>
          {colorants.length === 0 && <div className="muted">{tr("Add colorant products (type: tint colorant) in Inventory first.", "پہلے اسٹاک میں کلرنٹ پروڈکٹس شامل کریں۔")}</div>}
        </div>
        <div className="g g2">
          <Field label={tr("Selling price for the batch", "بیچ کی فروخت قیمت")} hint={tr("Leave empty to use the base paint price × tins.", "خالی چھوڑیں تو بیس قیمت × ڈبے۔")}><MoneyInput value={price} onChange={setPrice} /></Field>
          <Field label={tr("Note", "نوٹ")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </section>
      <aside className="card pad" style={{ display: "flex", flexDirection: "column", gap: 14, position: "sticky", top: 0 }}>
        <div style={{ display: "grid", placeItems: "center", padding: 18, borderRadius: 18, background: "var(--sf2)" }}><ProductArt kind="can" hex={hex} size={110} /></div>
        <div><div className="h2">{shade || tr("Unnamed shade", "بے نام شیڈ")}</div><div className="muted" style={{ fontSize: 13 }}>{base ? `${skuLabel(base, ur)} × ${baseQty}` : tr("Choose a base", "بیس منتخب کریں")} {totalL > 0 && <span className="num">· {totalL.toFixed(2)} L</span>}</div></div>
        <div style={{ fontSize: 13 }}>{used.map(([c, v]) => { const col = colorants.find((x: any) => x.id === +c); return <div key={c} className="row"><Swatch hex={col?.swatch} size={12} /><span style={{ flex: 1 }}>{col?.shade_en || col?.name_en}</span><span className="num">{v} ml</span></div>; })}</div>
        <div className="row" style={{ alignItems: "baseline" }}><span className="muted" style={{ flex: 1 }}>{tr("Price", "قیمت")}</span><span className="num" style={{ fontWeight: 800, fontSize: 20 }}>{rs(price ? num(price) : base ? num(base.price) * num(baseQty) : 0)}</span></div>
        <button className="btn pri" style={{ height: 50 }} disabled={!base || !used.length || num(baseQty) <= 0 || busy} onClick={submit}>{tr("Post mix & print label", "مکس پوسٹ کریں اور لیبل پرنٹ")}</button>
        <div className="faint" style={{ fontSize: 11.5 }}>{tr("Posting deducts the base tins and colorant from shop stock once. The mix then waits in Billing → Ready mixes. Tinted paint cannot be restocked.", "پوسٹ کرنے پر بیس اور کلرنٹ دکان کے اسٹاک سے ایک بار کٹتے ہیں۔ مکس بلنگ → تیار مکس میں انتظار کرتا ہے۔")}</div>
      </aside>
    </div>
  );
}

const JOB_ST: Record<string, [string, string, string]> = { ready: ["b-ac", "Ready to sell", "فروخت کے لیے تیار"], sold: ["b-ok", "Sold", "فروخت"], written_off: ["b-dg", "Written off", "ضائع"] };

function Jobs() {
  const { tr, lang, can } = useApp();
  const onErr = useErr();
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const list = useApi<any>(`mix-jobs?status=${status}&page=${page}`);
  const [wo, setWo] = useState<any | null>(null);
  const [reason, setReason] = useState("");
  const writeOff = async () => { try { await api(`mix-jobs/${wo.id}/write-off`, { body: { reason } }); setWo(null); setReason(""); list.reload(); } catch (e) { onErr(e); } };
  return (
    <>
      <div className="row scroll" style={{ gap: 6, marginBottom: 14, overflowX: "auto" }}>
        {[["", tr("All", "تمام")], ["ready", tr("Ready", "تیار")], ["sold", tr("Sold", "فروخت")], ["written_off", tr("Written off", "ضائع")]].map(([v, l]) => <button key={v} className="chip" style={{ height: 36 }} aria-pressed={status === v} onClick={() => { setStatus(v); setPage(1); }}>{l}</button>)}
      </div>
      <ErrorBox error={list.error} onRetry={list.reload} />
      {list.loading && !list.data && <Skeleton h={160} />}
      <div className="g g3">
        {list.data?.results.map((m: any) => (
          <div key={m.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <span style={{ width: 46, height: 46, borderRadius: 14, background: m.preview_hex || "var(--sf3)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.12)", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 800 }}>{m.shade_label || "—"}</div><div className="muted" style={{ fontSize: 12 }}>{lang === "ur" ? m.base_ur : m.base_en} × <span className="num">{fq(m.base_qty)}</span></div></div>
              <Badge cls={JOB_ST[m.status]?.[0] || "b-mu"}>{tr(JOB_ST[m.status]?.[1] || m.status, JOB_ST[m.status]?.[2] || m.status)}</Badge>
            </div>
            <div className="faint num" style={{ fontSize: 12 }}>{m.number} · {date(m.date, true)} · {m.operator}{m.recipe && ` · ${m.recipe}`}</div>
            {m.customer_name && <div style={{ fontSize: 13 }}><Icon name="user" size={13} /> {m.customer_name}</div>}
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>{m.lines.map((l: any) => <span key={l.code} className="badge b-mu"><Swatch hex={l.swatch} size={10} />{l.name_en} <span className="num">{fq(l.ml)}ml</span></span>)}</div>
            <div className="row"><span className="num" style={{ fontWeight: 800, fontSize: 17, flex: 1 }}>{rs(m.price)}</span>{m.sale && <span className="num faint">→ {m.sale}</span>}
              <button className="btn sm icon" aria-label={tr("Print label", "لیبل پرنٹ")} title={tr("Print label", "لیبل پرنٹ")} onClick={() => window.open(`/print/mix/${m.id}`, "_blank", "noopener,width=380,height=560")}><Icon name="print" size={15} /></button>
              {m.status === "ready" && can("stock_adjust") && <button className="btn sm" style={{ color: "var(--dg)" }} onClick={() => setWo(m)}>{tr("Write off", "ضائع کریں")}</button>}
            </div>
          </div>
        ))}
      </div>
      {list.data?.count === 0 && <Empty title={tr("No mix jobs", "کوئی مکس جاب نہیں")} icon="tinting" />}
      {list.data && <Pager page={page} count={list.data.count} onPage={setPage} />}
      {wo && <Modal title={tr("Write off mix", "مکس ضائع کریں")} sub={`${wo.number} · ${wo.shade_label}`} onClose={() => setWo(null)}
        footer={<><button className="btn" onClick={() => setWo(null)}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!reason.trim()} onClick={writeOff}>{tr("Write off", "ضائع کریں")}</button></>}>
        <Field label={tr("Reason", "وجہ")}><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr("e.g. customer did not collect, wrong shade", "مثلاً گاہک نہیں آیا، غلط شیڈ")} /></Field>
        <div className="faint" style={{ fontSize: 12 }}>{tr("The mix cost moves to stock loss.", "مکس کی لاگت اسٹاک نقصان میں جاتی ہے۔")}</div>
      </Modal>}
    </>
  );
}

function Recipes() {
  const { tr, lang, can } = useApp();
  const list = useApi<any[]>("recipes");
  const [edit, setEdit] = useState<any | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  return (
    <>
      {can("recipes_edit") && <div className="row" style={{ justifyContent: "flex-end", marginBottom: 14 }}><button className="btn pri" onClick={() => setEdit({})}><Icon name="plus" size={16} />{tr("New recipe", "نئی ریسیپی")}</button></div>}
      <div className="g g3">
        {list.data?.map((r) => (
          <div key={r.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="row" style={{ alignItems: "flex-start" }}>
              <span style={{ width: 46, height: 46, borderRadius: 14, background: r.preview_hex || "var(--sf3)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.12)", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 800 }}>{lang === "ur" && r.name_ur ? r.name_ur : r.name_en}</div><div className="muted" style={{ fontSize: 12 }}>{lang === "ur" ? r.base_ur : r.base_en}</div></div>
              <span className="badge b-in num">{r.code} v{r.version}</span>
            </div>
            {r.customer_name && <div style={{ fontSize: 13 }}><Icon name="user" size={13} /> {r.customer_name}</div>}
            <div style={{ fontSize: 12.5 }}>{r.lines.map((l: any) => <div key={l.colorant} className="row" style={{ gap: 6 }}><Swatch hex={l.swatch} size={10} /><span style={{ flex: 1 }}>{l.name_en}</span><span className="num">{l.ml_per_litre} ml/L</span></div>)}</div>
            <div className="row"><span className="faint" style={{ fontSize: 12, flex: 1 }}>{tr("used", "استعمال")} <span className="num">{r.uses}</span>× · {r.created_by}</span>
              {r.version > 1 && <button className="btn sm" onClick={() => setHist(r.code)}>{tr("History", "تاریخ")}</button>}
              {can("recipes_edit") && <button className="btn sm" onClick={() => setEdit(r)}>{tr("New version", "نیا ورژن")}</button>}</div>
          </div>
        ))}
      </div>
      {list.data?.length === 0 && <Empty title={tr("No recipes yet", "ابھی کوئی ریسیپی نہیں")} sub={tr("Save a recipe after a successful match so it can be repeated exactly.", "کامیاب میچ کے بعد ریسیپی محفوظ کریں تاکہ دوبارہ بالکل ویسا بنے۔")} icon="tinting" />}
      {edit && <RecipeForm r={edit.id ? edit : null} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); list.reload(); }} />}
      {hist && <RecipeHistory code={hist} onClose={() => setHist(null)} />}
    </>
  );
}

function RecipeHistory({ code, onClose }: { code: string; onClose: () => void }) {
  const { tr } = useApp();
  const { data } = useApi<any[]>(`recipes?code=${code}`);
  return (
    <Modal title={`${code} · ${tr("versions", "ورژن")}`} sub={tr("Old versions stay unchanged so past mixes remain traceable.", "پرانے ورژن محفوظ رہتے ہیں تاکہ پچھلے مکس کا ریکارڈ رہے۔")} onClose={onClose}>
      {data?.map((r) => (
        <div key={r.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--bd)" }}>
          <div className="row"><b className="num">v{r.version}</b>{r.is_current && <Badge cls="b-ok">{tr("Current", "موجودہ")}</Badge>}<span className="sp" /><span className="faint num" style={{ fontSize: 12 }}>{date(r.created_at, true)} · {r.created_by}</span></div>
          <div style={{ fontSize: 12.5 }}>{r.lines.map((l: any) => `${l.name_en} ${l.ml_per_litre} ml/L`).join(" · ")}</div>
        </div>
      ))}
    </Modal>
  );
}

function RecipeForm({ r, onClose, onSaved }: { r: any | null; onClose: () => void; onSaved: () => void }) {
  const { tr, lang } = useApp();
  const onErr = useErr();
  const skus = useSkus();
  const custs = useApi<any[]>("customers");
  const products = useMemo(() => Array.from(new Map((skus.data || []).filter((s: any) => s.kind === "paint").map((s: any) => [s.product, s])).values()), [skus.data]);
  const colorants = (skus.data || []).filter((s: any) => s.kind === "tint");
  const [f, setF] = useState({ name_en: r?.name_en || "", name_ur: r?.name_ur || "", base_product: r?.base_product || "", customer: r?.customer || "", preview_hex: r?.preview_hex || "#C9B28A", note: r?.note || "" });
  const [ml, setMl] = useState<Record<number, string>>(r ? Object.fromEntries(r.lines.map((l: any) => [l.colorant, String(l.ml_per_litre)])) : {});
  const save = async () => {
    try {
      const body = { ...f, lines: Object.entries(ml).filter(([, v]) => num(v) > 0).map(([c, v]) => ({ colorant: +c, ml_per_litre: v })) };
      await api(r ? `recipes/${r.id}/version` : "recipes", { method: r ? "PUT" : "POST", body });
      onSaved();
    } catch (e) { onErr(e); }
  };
  return (
    <Modal wide title={r ? `${r.code} · ${tr("new version", "نیا ورژن")} v${r.version + 1}` : tr("New recipe", "نئی ریسیپی")} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>{tr("Cancel", "منسوخ")}</button><button className="btn pri" disabled={!f.name_en.trim() || !f.base_product} onClick={save}>{tr("Save recipe", "ریسیپی محفوظ کریں")}</button></>}>
      <div className="g g3">
        <Field label={tr("Name", "نام")}><input className="input" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} /></Field>
        <Field label={tr("Name (Urdu)", "نام (اردو)")}><input className="input ur" dir="rtl" value={f.name_ur} onChange={(e) => setF({ ...f, name_ur: e.target.value })} /></Field>
        <Field label={tr("Base paint", "بیس پینٹ")}><select className="input" value={f.base_product} disabled={!!r} onChange={(e) => setF({ ...f, base_product: e.target.value })}><option value="">—</option>{products.map((p: any) => <option key={p.product} value={p.product}>{lang === "ur" ? p.name_ur : p.name_en}</option>)}</select></Field>
        <Field label={tr("Customer (optional)", "گاہک (اختیاری)")}><select className="input" value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })}><option value="">—</option>{custs.data?.map((c) => <option key={c.id} value={c.id}>{c.name_en}</option>)}</select></Field>
        <Field label={tr("Preview colour", "رنگ")}><input type="color" value={f.preview_hex} onChange={(e) => setF({ ...f, preview_hex: e.target.value })} style={{ width: "100%", height: 46, border: 0, background: "none" }} /></Field>
        <Field label={tr("Note", "نوٹ")}><input className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
      <div className="field">{tr("Colorant per litre of base (ml/L)", "فی لیٹر بیس کلرنٹ (ml/L)")}</div>
      <div className="g g3" style={{ gap: 10 }}>
        {colorants.map((c: any) => (
          <label key={c.id} className="row" style={{ gap: 10, padding: 10, borderRadius: 12, border: "1px solid var(--bd)" }}>
            <Swatch hex={c.swatch} size={24} radius={7} /><span style={{ flex: 1, fontSize: 12.5, fontWeight: 700 }}>{c.shade_en || c.name_en}</span>
            <input className="input num" style={{ width: 74, height: 38, textAlign: "end" }} inputMode="decimal" value={ml[c.id] || ""} onChange={(e) => setMl({ ...ml, [c.id]: e.target.value.replace(/[^\d.]/g, "") })} />
          </label>
        ))}
      </div>
    </Modal>
  );
}
