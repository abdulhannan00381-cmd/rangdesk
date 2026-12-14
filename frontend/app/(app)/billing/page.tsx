"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Badge, Confirm, METHODS, Meter, Modal, ProductArt, Skeleton } from "@/components/ui";
import { api, ApiError, newRef } from "@/lib/api";
import { useApi, useApp, useErr } from "@/lib/app";
import { isLight, num, qty as fq, rs } from "@/lib/fmt";

type Sku = any;
type Customer = { id: number; name_en: string; name_ur: string; phone: string; balance: number; credit_limit: number; price_tier: string; kind: string };
type Line = { key: string; sku?: number; mix?: any; qty: number; discount: number };
type Held = { id: string; at: string; customer: number | null; lines: Line[]; note: string };

const RECENT_KEY = "rd-recent-skus";
const HELD_KEY = "rd-held-bills";

function priceFor(s: Sku, tier: string) {
  if (tier === "painter" && s.painter_price) return num(s.painter_price);
  if (tier === "contractor" && s.contractor_price) return num(s.contractor_price);
  return num(s.price);
}

export default function Billing() {
  const { tr, lang, can, settings, toast, withApproval, bumpShift } = useApp();
  const onErr = useErr();
  const ur = lang === "ur";
  const shop = settings?.locations?.find((l) => l.kind === "shop");
  const skus = useApi<Sku[]>("skus");
  const cats = useApi<any[]>("categories");
  const custs = useApi<Customer[]>("customers");
  const mixes = useApi<any[]>("mixes/ready");
  const shift = useApi<any>("shifts/current");

  const [cat, setCat] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [picker, setPicker] = useState<number | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [customerId, setCustomerId] = useState<number | null>(null);
  const [method, setMethod] = useState<string>("cash");
  const [paid, setPaid] = useState<string>("");
  const [cartOpen, setCartOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [discFor, setDiscFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<any>(null);
  const [clientRef, setClientRef] = useState(() => newRef("pos"));
  const [held, setHeld] = useState<Held[]>([]);
  const [showHeld, setShowHeld] = useState(false);
  const [custPick, setCustPick] = useState(false);
  const [recent, setRecent] = useState<number[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"));
      setHeld(JSON.parse(localStorage.getItem(HELD_KEY) || "[]"));
    } catch {}
  }, []);
  const saveHeld = (h: Held[]) => { setHeld(h); try { localStorage.setItem(HELD_KEY, JSON.stringify(h)); } catch {} };

  const byId = useMemo(() => {
    const m = new Map<number, Sku>();
    (skus.data || []).forEach((s) => m.set(s.id, s));
    return m;
  }, [skus.data]);
  const customer = (custs.data || []).find((c) => c.id === customerId) || null;
  const tier = customer?.price_tier || "retail";
  const locId = String(shop?.id ?? "");
  const stockOf = (s: Sku) => num(s.stock?.[locId] ?? 0);

  // ---- products grouped into tiles (one tile per product family) -------------------------
  const families = useMemo(() => {
    const m = new Map<number, Sku[]>();
    (skus.data || []).filter((s) => s.kind !== "mixed").forEach((s) => { if (!m.has(s.product)) m.set(s.product, []); m.get(s.product)!.push(s); });
    return Array.from(m.values());
  }, [skus.data]);

  const q = query.trim().toLowerCase();
  const matchSku = (s: Sku) => !q || [s.name_en, s.name_ur, s.sku, s.barcode, s.brand, s.brand_ur, s.shade_en, s.shade_ur, s.shade_code, s.pack_en].join(" ").toLowerCase().includes(q);
  const famMatches = (f: Sku[], c: string) => {
    const vis = f.filter(matchSku);
    if (!vis.length) return false;
    if (inStockOnly && !vis.some((s) => stockOf(s) > 0)) return false;
    if (c === "all") return true;
    if (c === "fav") return f.some((s) => s.is_favorite);
    if (c === "recent") return f.some((s) => recent.includes(s.id));
    if (c === "mix") return false;
    return String(f[0].category) === c;
  };
  const tiles = cat === "mix" ? [] : families.filter((f) => famMatches(f, cat))
    .sort((a, b) => cat === "recent" ? Math.min(...a.map((s) => recent.indexOf(s.id)).filter((i) => i >= 0)) - Math.min(...b.map((s) => recent.indexOf(s.id)).filter((i) => i >= 0)) : 0);
  const mixTiles = (mixes.data || []).filter((m) => !lines.some((l) => l.mix?.id === m.id) && (!q || `${m.shade_label} ${m.customer_name} ${m.number}`.toLowerCase().includes(q)));

  const chips: [string, string, string | null, number][] = [
    ["all", tr("All", "تمام"), null, families.filter((f) => famMatches(f, "all")).length],
    ["fav", tr("Favourites", "پسندیدہ"), "#E0A23A", families.filter((f) => famMatches(f, "fav")).length],
    ["recent", tr("Recently sold", "حالیہ فروخت"), null, families.filter((f) => famMatches(f, "recent")).length],
    ...((cats.data || []).map((c, i) => [String(c.id), ur ? c.name_ur : c.name_en, ["#00806B", "#8C3A24", "#C07A12", "#3D6FD1", "#C89B5D"][i % 5], families.filter((f) => famMatches(f, String(c.id))).length] as [string, string, string, number])),
    ["mix", tr("Ready mixes", "تیار مکس"), "#B3246A", mixTiles.length],
  ];

  // ---- cart ---------------------------------------------------------------------------------
  const cartQty = (skuId: number) => lines.filter((l) => l.sku === skuId).reduce((a, l) => a + l.qty, 0);
  const add = useCallback((s: Sku, n = 1) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.sku === s.id);
      if (i >= 0) { const c = ls.slice(); c[i] = { ...c[i], qty: c[i].qty + n }; return c; }
      return [...ls, { key: `s${s.id}`, sku: s.id, qty: n, discount: 0 }];
    });
    setPicker(null);
  }, []);
  const addMix = (m: any) => setLines((ls) => ls.some((l) => l.mix?.id === m.id) ? ls : [...ls, { key: `m${m.id}`, mix: m, qty: 1, discount: 0 }]);
  const upd = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const remove = (key: string) => setLines((ls) => ls.filter((l) => l.key !== key));

  const priced = lines.map((l) => {
    if (l.mix) {
      const unit = num(l.mix.price);
      return { ...l, unit, gross: unit, total: unit - l.discount, name: `${ur ? l.mix.base_ur : l.mix.base_en}`, detail: `${tr("Tinted", "ٹنٹ")} · ${l.mix.shade_label} · ${l.mix.number}`, hex: l.mix.preview_hex, stock: 1 };
    }
    const s = byId.get(l.sku!);
    if (!s) return { ...l, unit: 0, gross: 0, total: 0, name: "?", detail: "", hex: "", stock: 0 };
    const unit = priceFor(s, tier);
    return { ...l, unit, gross: unit * l.qty, total: unit * l.qty - l.discount, name: ur ? s.name_ur : s.name_en,
      detail: [ur ? s.shade_ur || s.shade_en : s.shade_en, ur ? s.pack_ur || s.pack_en : s.pack_en, s.sku].filter(Boolean).join(" · "), hex: s.swatch, stock: stockOf(s) };
  });
  const subtotal = priced.reduce((a, l) => a + l.gross, 0);
  const discTotal = priced.reduce((a, l) => a + l.discount, 0);
  const taxRate = num(settings?.tax_rate);
  const tax = Math.round((subtotal - discTotal) * taxRate) / 100;
  const grand = subtotal - discTotal + tax;
  const isCredit = method === "udhaar";
  const paidN = isCredit ? (paid === "" ? 0 : num(paid)) : paid === "" ? grand : num(paid);
  const diff = paidN - grand;
  const credit = Math.max(0, -diff);
  const change = Math.max(0, diff);
  const overStock = priced.some((l) => !l.mix && l.qty > l.stock && !settings?.allow_negative_stock);
  const creditNoCustomer = credit > 0.004 && !customer;
  const overLimit = !!customer && credit > 0 && num(customer.balance) + credit > num(customer.credit_limit);
  const changeNonCash = change > 0.004 && method !== "cash";
  const items = lines.reduce((a, l) => a + l.qty, 0);
  const canPay = lines.length > 0 && !creditNoCustomer && !overStock && !changeNonCash && !busy && !!shift.data;

  const reset = () => { setLines([]); setPaid(""); setMethod("cash"); setCustomerId(null); setClientRef(newRef("pos")); setCartOpen(false); };

  const complete = async () => {
    if (!canPay) return;
    setBusy(true);
    const body: any = {
      client_ref: clientRef, customer: customer?.id ?? null, location: shop?.id,
      lines: lines.map((l) => (l.mix ? { mix_job: l.mix.id, unit_price: l.mix.price, discount: l.discount } : { sku: l.sku, qty: l.qty, discount: l.discount })),
      payments: isCredit ? (paidN > 0 ? [{ method: "cash", amount: paidN }] : []) : paidN > 0 ? [{ method, amount: paidN }] : [],
    };
    try {
      const sale = await withApproval((approval) => api("sales", { body: { ...body, approval } }));
      const ids = lines.filter((l) => l.sku).map((l) => l.sku!) as number[];
      const nr = [...ids, ...recent.filter((x) => !ids.includes(x))].slice(0, 30);
      setRecent(nr);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(nr)); } catch {}
      setDone(sale);
      reset();
      skus.reload(); custs.reload(); mixes.reload(); shift.reload(); bumpShift();
    } catch (e) {
      if (e instanceof ApiError && e.code === "insufficient_stock") skus.reload();
      onErr(e);
    } finally {
      setBusy(false);
    }
  };

  // keyboard: F9 pay, F2 search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F9") { e.preventDefault(); complete(); }
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const onSearchKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    const code = query.trim();
    if (!code) return;
    const exact = (skus.data || []).find((s) => s.barcode === code || s.sku.toLowerCase() === code.toLowerCase());
    if (exact) {
      if (stockOf(exact) <= 0 && !settings?.allow_negative_stock) { toast(tr("Out of stock", "اسٹاک ختم ہے"), "err"); return; }
      add(exact); setQuery(""); toast(`${ur ? exact.name_ur : exact.name_en} +1`, "ok"); return;
    }
    if (tiles.length === 1 && tiles[0].length === 1) { add(tiles[0][0]); setQuery(""); }
  };

  const hold = () => {
    if (!lines.length) return;
    saveHeld([...held, { id: newRef("hold"), at: new Date().toISOString(), customer: customerId, lines, note: customer ? (ur ? customer.name_ur || customer.name_en : customer.name_en) : tr("Walk-in", "واک اِن") }]);
    reset();
    toast(tr("Bill held on this device", "بل اس ڈیوائس پر ہولڈ کر دیا گیا"), "ok");
  };

  // ---- shift gate -----------------------------------------------------------------------------
  if (!shift.loading && !shift.data && !shift.error) return <OpenShift onOpened={() => { shift.reload(); bumpShift(); }} />;

  const loading = skus.loading && !skus.data;
  const pk = picker !== null ? families.find((f) => f[0].product === picker) : null;

  return (
    <div className="pos" style={{ flex: 1, height: "auto", minHeight: 0 }}>
      <section className="pos-l" aria-label={tr("Products", "پروڈکٹس")}>
        <div style={{ padding: "18px 24px 12px", display: "flex", flexDirection: "column", gap: 12, borderBottom: "1px solid var(--bd)", background: "var(--sf)" }}>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <label className="search" style={{ maxWidth: "none", flex: "1 1 320px", height: 48, background: "var(--sf)" }}>
              <Icon name="search" style={{ color: "var(--mu)" }} />
              <span className="sr">{tr("Search products", "پروڈکٹ تلاش")}</span>
              <input ref={searchRef} autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey} style={{ fontSize: 15 }}
                placeholder={tr("Search name (English / اردو), SKU, barcode, brand or shade…", "نام (اردو / انگریزی)، SKU، بارکوڈ، برانڈ یا شیڈ…")} />
              {query && <button className="btn sm icon ghost" onClick={() => setQuery("")} aria-label={tr("Clear", "صاف")}><Icon name="x" size={15} /></button>}
              <span className="badge b-ac" style={{ height: 30, borderRadius: 9 }} title={tr("Scan a barcode, or type it and press Enter", "بارکوڈ اسکین کریں یا لکھ کر Enter دبائیں")}><Icon name="barcode" size={15} /><span className="hide-sm">{tr("Scanner ready", "اسکینر تیار")}</span></span>
            </label>
            <div className="seg hide-sm" role="group" aria-label={tr("Stock filter", "اسٹاک فلٹر")}>
              <button aria-pressed={inStockOnly} onClick={() => setInStockOnly(true)}>{tr("In stock", "صرف دستیاب")}</button>
              <button aria-pressed={!inStockOnly} onClick={() => setInStockOnly(false)}>{tr("Show all", "سب دکھائیں")}</button>
            </div>
          </div>
          <div className="row scroll" style={{ gap: 8, overflowX: "auto", paddingBottom: 2 }}>
            {chips.map(([id, label, dot, n]) => (
              <button key={id} className="chip" aria-pressed={cat === id} onClick={() => setCat(id)}>
                {dot && <span className="sw" style={{ width: 10, height: 10, borderRadius: "50%", background: dot }} />}{label}<span className="num" style={{ opacity: 0.6, fontSize: 12 }}>{n}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="scroll" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "18px 24px 24px" }}>
          {loading && <div className="tiles">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="tile"><Skeleton h={96} r={11} /><Skeleton h={14} w="80%" /><Skeleton h={12} w="50%" /></div>)}</div>}
          <div className="tiles">
            {cat === "mix" && mixTiles.map((m) => (
              <button key={m.id} className="tile" onClick={() => addMix(m)} aria-label={`${m.shade_label} ${rs(m.price)}`}>
                <div className="art" style={{ background: isLight(m.preview_hex) ? "var(--sf3)" : (m.preview_hex || "#ccc") + "24" }}><ProductArt kind="can" hex={m.preview_hex} /></div>
                <div className="tname">{m.shade_label || m.number}</div>
                <div className="tmeta">{ur ? m.base_ur : m.base_en}</div>
                <div className="tmeta">{m.customer_name || tr("No customer", "گاہک نہیں")} · <span className="num">{m.number}</span></div>
                <div style={{ marginTop: "auto", padding: "8px 2px 0", display: "flex", justifyContent: "space-between" }}><span className="price num">{rs(m.price)}</span><Badge cls="b-ac">{tr("Ready", "تیار")}</Badge></div>
              </button>
            ))}
            {tiles.map((f) => <Tile key={f[0].product} f={f} tier={tier} stockOf={stockOf} cartQty={f.reduce((a, s) => a + cartQty(s.id), 0)} ur={ur} tr={tr}
              onClick={() => (f.length > 1 ? setPicker(f[0].product) : add(f[0]))} allowNeg={!!settings?.allow_negative_stock} />)}
          </div>
          {!loading && tiles.length === 0 && (cat !== "mix" || mixTiles.length === 0) && (
            <div className="card" style={{ padding: 48, textAlign: "center", marginTop: 8 }}>
              <div className="h2">{cat === "mix" ? tr("No mixes waiting", "کوئی مکس منتظر نہیں") : tr("No products found", "کوئی پروڈکٹ نہیں ملی")}</div>
              <div className="muted" style={{ marginTop: 6 }}>{cat === "mix" ? tr("Post a mix from Tinting, then sell it here.", "ٹنٹنگ سے مکس پوسٹ کریں، پھر یہاں فروخت کریں۔") : tr("Try different words or clear the filters.", "تلاش کے الفاظ بدلیں یا فلٹر صاف کریں۔")}</div>
              <button className="btn sm" onClick={() => { setQuery(""); setCat("all"); setInStockOnly(false); }} style={{ marginTop: 14 }}>{tr("Clear filters", "فلٹر صاف کریں")}</button>
            </div>
          )}
          <p className="faint" style={{ fontSize: 12, margin: "18px 2px 0" }}>{tr("Shade swatches are approximate on screen. Prices come from your product list.", "شیڈ کا رنگ اسکرین پر تقریبی ہے۔ قیمتیں آپ کی پروڈکٹ لسٹ سے ہیں۔")}</p>
        </div>
        <button className="btn pri cartfab" onClick={() => setCartOpen(true)} style={{ height: 56, borderRadius: 16, justifyContent: "space-between", padding: "0 18px" }}>
          <span>{tr("View bill", "بل دیکھیں")} · <span className="num">{items}</span></span><span className="num" style={{ fontSize: 16 }}>{rs(grand)}</span>
        </button>
      </section>

      <aside className={"pos-r" + (cartOpen ? " open" : "")} aria-label={tr("Current bill", "موجودہ بل")}>
        <div style={{ padding: "16px 18px 14px", display: "flex", flexDirection: "column", gap: 12, borderBottom: "1px solid var(--bd)" }}>
          <div className="row">
            <div style={{ minWidth: 0 }}><div className="h2">{tr("Current bill", "موجودہ بل")}</div><div className="num faint" style={{ fontSize: 12 }}>{tr("New invoice number on save", "محفوظ کرنے پر نیا انوائس نمبر")}</div></div>
            <div className="sp" />
            <button className="btn sm" onClick={hold} disabled={!lines.length}><Icon name="pause" size={14} />{tr("Hold", "ہولڈ")}</button>
            <button className="btn sm" onClick={() => setShowHeld(true)} disabled={!held.length}>{tr("Held", "ہولڈ بل")}{!!held.length && <span className="badge b-wa num" style={{ height: 20, padding: "0 7px" }}>{held.length}</span>}</button>
            <button className="btn sm icon" onClick={() => lines.length && setConfirmClear(true)} aria-label={tr("Clear bill", "بل صاف کریں")} title={tr("Clear bill", "بل صاف کریں")} style={{ color: "var(--dg)" }}><Icon name="trash" size={16} /></button>
            <button className="btn sm icon only-sm" onClick={() => setCartOpen(false)} aria-label={tr("Close", "بند کریں")}><Icon name="x" size={16} /></button>
          </div>
          <button onClick={() => setCustPick(true)} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 14, background: "var(--sf2)", border: "1px solid var(--bd)", cursor: "pointer", textAlign: "start" }}>
            <span className="avatar" style={{ background: customer ? "var(--acs)" : "var(--sf3)", color: customer ? "var(--ac)" : "var(--mu)" }}>{customer ? (ur && customer.name_ur ? customer.name_ur : customer.name_en).slice(0, 1) : "?"}</span>
            <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>{customer ? (ur && customer.name_ur ? customer.name_ur : customer.name_en) : tr("Walk-in customer", "عام گاہک (واک اِن)")}</span>
              <span style={{ fontSize: 12, color: "var(--mu)" }}>{customer ? <><span className="num">{customer.phone}</span> · {tierLabel(customer.price_tier, tr)}</> : tr("Tap to choose a customer (needed for udhaar)", "گاہک منتخب کریں (ادھار کے لیے ضروری)")}</span>
            </span>
            {customer && (
              <span style={{ textAlign: "end", minWidth: 96 }}>
                <span className="num" style={{ display: "block", fontWeight: 800, color: num(customer.balance) > 0 ? "var(--wa)" : "var(--ok)" }}>{rs(customer.balance)}</span>
                <Meter value={num(customer.balance)} max={num(customer.credit_limit)} color="var(--wa)" h={5} />
                <span style={{ fontSize: 11, color: "var(--mu)" }}>{tr("of", "حد")} <span className="num">{rs(customer.credit_limit)}</span></span>
              </span>
            )}
          </button>
        </div>

        <div className="scroll" style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 18px" }}>
          {!lines.length && (
            <div style={{ padding: "56px 16px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <Icon name="billing" size={56} stroke={1.3} style={{ color: "var(--fa)" }} />
              <div className="h2">{tr("Bill is empty", "بل خالی ہے")}</div>
              <div className="muted" style={{ fontSize: 13, maxWidth: 260 }}>{tr("Tap a product tile or scan a barcode to start.", "کسی ٹائل پر کلک کریں یا بارکوڈ اسکین کریں۔")}</div>
              <div className="faint" style={{ fontSize: 12 }}><span className="kbd">F2</span> {tr("search", "تلاش")} · <span className="kbd">F9</span> {tr("complete sale", "فروخت مکمل")}</div>
            </div>
          )}
          {priced.map((l) => (
            <div key={l.key} style={{ padding: "14px 0", borderBottom: "1px solid var(--bd)", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0, background: l.hex || "var(--sf3)", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.12)" }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: ur ? 1.9 : 1.35 }}>{l.name}</div>
                  <div style={{ fontSize: 12, color: "var(--mu)" }}>{l.detail}</div>
                  {!l.mix && l.qty > l.stock && <div className="err">{tr("Only", "صرف")} <span className="num">{fq(l.stock)}</span> {tr("in stock", "دستیاب")}</div>}
                </div>
                <div style={{ textAlign: "end" }}>
                  <div className="num" style={{ fontWeight: 800, fontSize: 14.5 }}>{rs(l.total)}</div>
                  {l.discount > 0 && <div className="num" style={{ fontSize: 11.5, color: "var(--ok)", fontWeight: 700 }}>−{rs(l.discount)}</div>}
                </div>
              </div>
              <div className="row" style={{ gap: 8, paddingInlineStart: 46 }}>
                {l.mix ? <span className="badge b-ac">{tr("1 mixed batch", "1 مکس بیچ")}</span> : (
                  <div className="stepper">
                    <button onClick={() => (l.qty > 1 ? upd(l.key, { qty: l.qty - 1 }) : remove(l.key))} aria-label={tr("Decrease", "کم کریں")}>−</button>
                    <input value={l.qty} inputMode="numeric" aria-label={tr("Quantity", "مقدار")} onChange={(e) => { const n = parseInt(e.target.value, 10); upd(l.key, { qty: isNaN(n) || n < 1 ? 1 : n }); }} />
                    <button onClick={() => upd(l.key, { qty: l.qty + 1 })} aria-label={tr("Increase", "بڑھائیں")}>+</button>
                  </div>
                )}
                <span className="muted" style={{ fontSize: 12 }}>× <span className="num">{rs(l.unit)}</span></span>
                <div className="sp" />
                <button className="btn sm ghost" style={{ color: "var(--mu)", height: 30, padding: "0 8px" }} onClick={() => setDiscFor(l.key)}>{tr("Discount", "رعایت")}</button>
                <button className="btn sm icon ghost" onClick={() => remove(l.key)} aria-label={tr("Remove", "ہٹائیں")} style={{ color: "var(--mu)" }}><Icon name="x" size={15} stroke={2.2} /></button>
              </div>
            </div>
          ))}
        </div>

        <div style={{ padding: "14px 18px 16px", borderTop: "1px solid var(--bd)", background: "var(--sf2)", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto", rowGap: 3, columnGap: 12, fontSize: 13 }}>
            <span className="muted">{tr("Subtotal", "ذیلی کل")}</span><span className="num" style={{ textAlign: "end", fontWeight: 600 }}>{rs(subtotal)}</span>
            <span className="muted">{tr("Discounts", "رعایت")}</span><span className="num" style={{ textAlign: "end", fontWeight: 600 }}>− {rs(discTotal)}</span>
            <span className="muted">{(settings?.tax_label || tr("Tax", "ٹیکس"))} (<span className="num">{taxRate}%</span>)</span><span className="num" style={{ textAlign: "end", fontWeight: 600 }}>{rs(tax, { decimals: true })}</span>
          </div>
          <div className="row" style={{ alignItems: "baseline", paddingTop: 8, borderTop: "1px dashed var(--bd2)" }}>
            <span style={{ fontWeight: 800, fontSize: 15 }}>{tr("Grand total", "کل رقم")}</span><div className="sp" />
            <span className="num" style={{ fontWeight: 800, fontSize: 28, letterSpacing: "-.02em" }}>{rs(grand, { decimals: true })}</span>
          </div>
          <div className="paym" role="group" aria-label={tr("Payment method", "ادائیگی کا طریقہ")}>
            {[...METHODS, { id: "udhaar", en: "Udhaar", ur: "ادھار", dot: "#C07A12" }].map((m) => (
              <button key={m.id} aria-pressed={method === m.id} onClick={() => { setMethod(m.id); setPaid(m.id === "udhaar" ? "0" : ""); }}>
                <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: m.dot }} />{ur ? m.ur : m.en}
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, height: 46, padding: "0 12px", borderRadius: 12, background: "var(--sf)", border: "1px solid var(--bd)" }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: "var(--mu)", whiteSpace: "nowrap" }}>{isCredit ? tr("Paid now (cash)", "ابھی نقد") : tr("Received", "وصول شدہ")}</span>
              <input value={paid === "" ? String(Math.round(grand * 100) / 100) : paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d.]/g, ""))} onFocus={(e) => e.target.select()} inputMode="decimal" className="num"
                style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", outline: "none", fontWeight: 800, fontSize: 16, textAlign: "end" }} aria-label={tr("Amount received", "وصول شدہ رقم")} />
            </label>
            <div style={{ flexShrink: 0, minWidth: 104, textAlign: "end", padding: "4px 12px", borderRadius: 12, background: diff >= 0 ? "var(--oks)" : "var(--was)" }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: diff >= 0 ? "var(--ok)" : "var(--wa)" }}>{diff >= 0 ? tr("Change", "واپسی") : tr("On credit", "ادھار باقی")}</div>
              <div className="num" style={{ fontWeight: 800, color: diff >= 0 ? "var(--ok)" : "var(--wa)" }}>{rs(Math.abs(diff), { decimals: true })}</div>
            </div>
          </div>
          {creditNoCustomer && lines.length > 0 && <Warn text={tr("Udhaar needs a named customer. Choose one above.", "ادھار کے لیے نام والا گاہک منتخب کریں۔")} />}
          {overLimit && <Warn text={tr("Over credit limit — a manager will be asked to approve.", "ادھار حد سے زیادہ — مینیجر کی منظوری درکار ہوگی۔")} kind="wa" />}
          {changeNonCash && <Warn text={tr("Change can only be given in cash. Lower the amount or choose Cash.", "واپسی صرف نقد میں۔ رقم کم کریں یا نقد منتخب کریں۔")} />}
          {overStock && <Warn text={tr("Some lines are more than the stock on hand.", "کچھ آئٹمز اسٹاک سے زیادہ ہیں۔")} />}
          <button className="paybtn" disabled={!canPay} onClick={complete}>
            <span>{busy ? tr("Saving…", "محفوظ ہو رہا ہے…") : tr("Complete sale", "فروخت مکمل کریں")} <span className="kbd" style={{ background: "rgba(255,255,255,.18)", color: "inherit", borderColor: "rgba(255,255,255,.3)" }}>F9</span></span>
            <span className="num" style={{ fontSize: 18 }}>{rs(grand)}</span>
          </button>
          <div className="faint hide-md" style={{ fontSize: 11, textAlign: "center", lineHeight: 1.5 }}>{tr("Payment methods are recorded only. No live payment gateway is connected.", "ادائیگی کا طریقہ صرف ریکارڈ ہوتا ہے، کوئی آن لائن گیٹ وے منسلک نہیں۔")}</div>
        </div>
      </aside>

      {pk && <Picker f={pk} tier={tier} stockOf={stockOf} ur={ur} tr={tr} onClose={() => setPicker(null)} onAdd={(s) => add(s)} allowNeg={!!settings?.allow_negative_stock} />}
      {confirmClear && <Confirm title={tr("Clear this bill?", "یہ بل صاف کریں؟")} body={tr("All items will be removed. No sale has been recorded.", "تمام آئٹمز ہٹ جائیں گے۔ کوئی فروخت ریکارڈ نہیں ہوئی۔")}
        yes={tr("Clear bill", "بل صاف کریں")} danger onNo={() => setConfirmClear(false)} onYes={() => { reset(); setConfirmClear(false); }} />}
      {discFor && <DiscountDialog line={priced.find((l) => l.key === discFor)!} onClose={() => setDiscFor(null)} onSave={(d) => { upd(discFor, { discount: d }); setDiscFor(null); }}
        limit={num(settings?.cashier_max_discount_pct)} isCashier={!can("discount_over_limit")} />}
      {custPick && <CustomerPicker list={custs.data || []} onClose={() => setCustPick(false)} onPick={(id) => { setCustomerId(id); setCustPick(false); }} onCreated={(c) => { custs.reload(); setCustomerId(c.id); setCustPick(false); }} />}
      {showHeld && (
        <Modal title={tr("Held bills (this device)", "ہولڈ بل (اس ڈیوائس پر)")} onClose={() => setShowHeld(false)}>
          {held.map((h) => (
            <div key={h.id} className="row" style={{ padding: "10px 0", borderBottom: "1px solid var(--bd)" }}>
              <div style={{ flex: 1 }}><div style={{ fontWeight: 700 }}>{h.note}</div><div className="muted num" style={{ fontSize: 12 }}>{new Date(h.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · {h.lines.length} {tr("lines", "آئٹمز")}</div></div>
              <button className="btn sm" onClick={() => saveHeld(held.filter((x) => x.id !== h.id))}>{tr("Discard", "ختم")}</button>
              <button className="btn sm pri" onClick={() => {
                if (lines.length) hold();
                setLines(h.lines.filter((l) => !l.mix)); setCustomerId(h.customer); saveHeld(held.filter((x) => x.id !== h.id)); setShowHeld(false);
              }}>{tr("Resume", "دوبارہ کھولیں")}</button>
            </div>
          ))}
        </Modal>
      )}
      {done && <SaleDone sale={done} onClose={() => { setDone(null); searchRef.current?.focus(); }} />}
    </div>
  );
}

function tierLabel(t: string, tr: (a: string, b: string) => string) {
  return t === "painter" ? tr("Painter rate", "پینٹر ریٹ") : t === "contractor" ? tr("Contractor rate", "ٹھیکیدار ریٹ") : tr("Retail price", "ریٹیل قیمت");
}

function Warn({ text, kind = "dg" }: { text: string; kind?: "dg" | "wa" }) {
  return (
    <div role="alert" className="row" style={{ gap: 8, fontSize: 12.5, padding: "8px 12px", borderRadius: 10, background: `var(--${kind}s)`, color: `var(--${kind})`, fontWeight: 600 }}>
      <Icon name="alert" size={16} stroke={2.2} />{text}
    </div>
  );
}

function stockBadge(n: number, tr: (a: string, b: string) => string) {
  return n <= 0 ? { label: tr("Out", "ختم"), cls: "b-dg" } : n <= 5 ? { label: `${tr("Low", "کم")} · ${fq(n)}`, cls: "b-wa" } : { label: `${fq(n)} ${tr("in stock", "دستیاب")}`, cls: "b-ok" };
}

function Tile({ f, tier, stockOf, cartQty, ur, tr, onClick, allowNeg }: { f: Sku[]; tier: string; stockOf: (s: Sku) => number; cartQty: number; ur: boolean; tr: any; onClick: () => void; allowNeg: boolean }) {
  const s0 = f[0];
  const multi = f.length > 1;
  const shades = Array.from(new Map(f.map((s) => [s.shade_en, s])).values());
  const hex = s0.swatch || (s0.kind === "tool" ? "#C89B5D" : "#C9CFCC");
  const stock = f.reduce((a, s) => a + stockOf(s), 0);
  const st = stockBadge(stock, tr);
  const minPrice = Math.min(...f.map((s) => priceFor(s, tier)));
  const fav = f.some((s) => s.is_favorite);
  const packs = Array.from(new Set(f.map((s) => (ur ? s.pack_ur || s.pack_en : s.pack_en))));
  return (
    <button className="tile" onClick={onClick} disabled={stock <= 0 && !allowNeg} aria-label={`${ur ? s0.name_ur : s0.name_en}, ${st.label}`}>
      <div className="art" style={{ background: isLight(hex) ? "var(--sf3)" : hex + "24" }}>
        <ProductArt kind={s0.illustration} hex={s0.swatch || undefined} />
        {multi && shades.length > 1 && (
          <span className="badge" style={{ position: "absolute", bottom: 8, insetInlineEnd: 8, background: "var(--sf)", color: "var(--tx)", boxShadow: "var(--sh1)" }}>
            <span style={{ display: "inline-flex" }}>{shades.slice(0, 5).map((s) => <span key={s.id} style={{ width: 9, height: 9, borderRadius: "50%", marginInlineStart: -3, border: "1.5px solid var(--sf)", background: s.swatch || "#ccc" }} />)}</span>
            <span className="num">{shades.length}</span> {tr("shades", "شیڈ")}
          </span>
        )}
        {cartQty > 0 && <span className="qtyb">{cartQty}</span>}
        {fav && <span style={{ position: "absolute", top: 9, insetInlineEnd: 9, color: "#E0A23A" }} title={tr("Favourite", "پسندیدہ")}><Icon name="star" size={16} /></span>}
      </div>
      <div className="tname">{ur ? s0.name_ur : s0.name_en}</div>
      <div className="tmeta">{!multi && s0.swatch && <span className="sw" style={{ background: s0.swatch }} />}<span>{s0.brand === "Generic (demo)" ? tr("Generic", "عام") : ur ? s0.brand_ur || s0.brand : s0.brand}{!multi && s0.shade_en ? ` · ${ur ? s0.shade_ur || s0.shade_en : s0.shade_en}` : ""}</span></div>
      <div className="tmeta" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block" }}>{packs.join(" · ")}</div>
      <div style={{ marginTop: "auto", padding: "8px 2px 0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span className="price num">{multi ? `${rs(minPrice)}+` : rs(minPrice)}</span>
        <Badge cls={st.cls}>{st.label}</Badge>
      </div>
    </button>
  );
}

function Picker({ f, tier, stockOf, ur, tr, onClose, onAdd, allowNeg }: { f: Sku[]; tier: string; stockOf: (s: Sku) => number; ur: boolean; tr: any; onClose: () => void; onAdd: (s: Sku) => void; allowNeg: boolean }) {
  const shades = Array.from(new Map(f.map((s) => [s.shade_en, s])).values());
  const [shade, setShade] = useState(shades[0].shade_en);
  const packsFor = f.filter((s) => s.shade_en === shade);
  const [packId, setPackId] = useState<number>(packsFor.find((s) => s.pack_en.startsWith("Gallon"))?.id ?? packsFor[0].id);
  const sel = packsFor.find((s) => s.id === packId) || packsFor[0];
  const s0 = f[0];
  return (
    <Modal title={ur ? s0.name_ur : s0.name_en} sub={tr("Choose shade and pack", "شیڈ اور پیک منتخب کریں")} onClose={onClose}
      footer={<button className="btn pri" onClick={() => onAdd(sel)} disabled={stockOf(sel) <= 0 && !allowNeg} style={{ height: 52, borderRadius: 14, fontSize: 15, flex: 1 }}>
        {tr("Add to bill", "بل میں شامل کریں")} · <span className="num">{rs(priceFor(sel, tier))}</span></button>}>
      {shades.length > 1 && <>
        <div className="field">{tr("Shade", "شیڈ")}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 8 }}>
          {shades.map((s) => (
            <button key={s.shade_en} className="opt" aria-pressed={shade === s.shade_en} onClick={() => { setShade(s.shade_en); const p = f.filter((x) => x.shade_en === s.shade_en); setPackId((p.find((x) => x.pack_en === sel.pack_en) || p[0]).id); }}>
              <span aria-hidden="true" style={{ width: 30, height: 30, borderRadius: 9, background: s.swatch || "#ccc", boxShadow: "inset 0 0 0 1px rgba(0,0,0,.14)" }} />{ur ? s.shade_ur || s.shade_en : s.shade_en || "—"}
            </button>
          ))}
        </div>
      </>}
      <div className="field">{tr("Pack size", "پیک سائز")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
        {packsFor.map((k) => { const st = stockBadge(stockOf(k), tr); return (
          <button key={k.id} className="opt" aria-pressed={k.id === sel.id} onClick={() => setPackId(k.id)} style={{ flexDirection: "column", alignItems: "flex-start", gap: 0, padding: "10px 12px" }}>
            <span style={{ fontWeight: 800 }}>{ur ? k.pack_ur || k.pack_en : k.pack_en}</span>
            <span className="num muted" style={{ fontSize: 12 }}>{k.sku}</span>
            <span className="num" style={{ fontWeight: 800, marginTop: 4 }}>{rs(priceFor(k, tier))}</span>
            <span className={"badge " + st.cls} style={{ marginTop: 6 }}><i />{st.label}</span>
          </button>
        ); })}
      </div>
      <div className="faint" style={{ fontSize: 11.5 }}>{tr("On-screen swatches are approximate previews, not a colour match.", "اسکرین پر رنگ تقریبی ہے، اصل رنگ سے مختلف ہو سکتا ہے۔")}</div>
    </Modal>
  );
}

function DiscountDialog({ line, onClose, onSave, limit, isCashier }: { line: any; onClose: () => void; onSave: (d: number) => void; limit: number; isCashier: boolean }) {
  const { tr } = useApp();
  const [mode, setMode] = useState<"amt" | "pct">("amt");
  const [v, setV] = useState(line.discount ? String(line.discount) : "");
  const amount = mode === "amt" ? num(v) : Math.round((line.gross * num(v)) / 100);
  const invalid = amount < 0 || amount > line.gross;
  const over = isCashier && amount > (line.gross * limit) / 100;
  return (
    <Modal title={tr("Line discount", "آئٹم رعایت")} sub={`${line.name} · ${rs(line.gross)}`} onClose={onClose}
      footer={<><button className="btn" onClick={() => onSave(0)}>{tr("Remove discount", "رعایت ختم")}</button><button className="btn pri" disabled={invalid} onClick={() => onSave(amount)}>{tr("Apply", "لاگو کریں")} · <span className="num">{rs(amount)}</span></button></>}>
      <div className="seg" role="group" aria-label="mode"><button aria-pressed={mode === "amt"} onClick={() => setMode("amt")}>Rs</button><button aria-pressed={mode === "pct"} onClick={() => setMode("pct")}>%</button></div>
      <input className="input num" autoFocus inputMode="decimal" value={v} onChange={(e) => setV(e.target.value.replace(/[^\d.]/g, ""))} aria-invalid={invalid} aria-label={tr("Discount", "رعایت")} />
      {invalid && <div className="err">{tr("Discount cannot be more than the line amount.", "رعایت آئٹم کی رقم سے زیادہ نہیں ہو سکتی۔")}</div>}
      {over && !invalid && <div className="badge b-wa" style={{ height: "auto", padding: "6px 10px", whiteSpace: "normal" }}>{tr(`Above the cashier limit of ${limit}% — a manager will approve at checkout.`, `کیشیئر کی حد ${limit}٪ سے زیادہ — فروخت پر مینیجر منظوری دے گا۔`)}</div>}
    </Modal>
  );
}

function CustomerPicker({ list, onClose, onPick, onCreated }: { list: Customer[]; onClose: () => void; onPick: (id: number | null) => void; onCreated: (c: Customer) => void }) {
  const { tr, lang, can } = useApp();
  const onErr = useErr();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name_en: "", name_ur: "", phone: "", kind: "retail" });
  const ur = lang === "ur";
  const t = q.trim().toLowerCase();
  const rows = list.filter((c) => !t || `${c.name_en} ${c.name_ur} ${c.phone}`.toLowerCase().includes(t)).slice(0, 40);
  const create = async () => {
    try {
      const c = await api<Customer>("customers", { body: { ...form, price_tier: form.kind === "retail" ? "retail" : form.kind } });
      onCreated(c);
    } catch (e) { onErr(e); }
  };
  return (
    <Modal title={tr("Choose customer", "گاہک منتخب کریں")} onClose={onClose}
      footer={adding ? <><button className="btn" onClick={() => setAdding(false)}>{tr("Back", "واپس")}</button><button className="btn pri" disabled={!form.name_en.trim()} onClick={create}>{tr("Save customer", "گاہک محفوظ کریں")}</button></>
        : can("customers_edit") ? <button className="btn" onClick={() => setAdding(true)}><Icon name="plus" size={16} />{tr("New customer", "نیا گاہک")}</button> : undefined}>
      {adding ? (
        <>
          <label className="field">{tr("Name (English)", "نام (انگریزی)")}<input className="input" value={form.name_en} onChange={(e) => setForm({ ...form, name_en: e.target.value })} /></label>
          <label className="field">{tr("Name (Urdu)", "نام (اردو)")}<input className="input ur" dir="rtl" value={form.name_ur} onChange={(e) => setForm({ ...form, name_ur: e.target.value })} style={{ height: 46 }} /></label>
          <label className="field">{tr("Phone", "فون")}<input className="input num" dir="ltr" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <div className="field">{tr("Type", "قسم")}</div>
          <div className="seg"><button aria-pressed={form.kind === "retail"} onClick={() => setForm({ ...form, kind: "retail" })}>{tr("Retail", "عام")}</button><button aria-pressed={form.kind === "painter"} onClick={() => setForm({ ...form, kind: "painter" })}>{tr("Painter", "پینٹر")}</button><button aria-pressed={form.kind === "contractor"} onClick={() => setForm({ ...form, kind: "contractor" })}>{tr("Contractor", "ٹھیکیدار")}</button></div>
          <div className="faint" style={{ fontSize: 12 }}>{tr("New customers start with a credit limit of 0. A manager can raise it in Khata.", "نئے گاہک کی ادھار حد 0 ہوتی ہے۔ مینیجر کھاتہ میں بڑھا سکتا ہے۔")}</div>
        </>
      ) : (
        <>
          <input className="input" autoFocus placeholder={tr("Search name or phone…", "نام یا فون تلاش کریں…")} value={q} onChange={(e) => setQ(e.target.value)} />
          <div>
            <button className="list-item" onClick={() => onPick(null)}><span className="avatar" style={{ background: "var(--sf3)", color: "var(--mu)" }}>?</span><span style={{ flex: 1, fontWeight: 700 }}>{tr("Walk-in customer", "عام گاہک (واک اِن)")}</span></button>
            {rows.map((c) => (
              <button key={c.id} className="list-item" onClick={() => onPick(c.id)}>
                <span className="avatar" style={{ background: "var(--acs)", color: "var(--ac)" }}>{(ur && c.name_ur ? c.name_ur : c.name_en).slice(0, 1)}</span>
                <span style={{ flex: 1, minWidth: 0 }}><span style={{ display: "block", fontWeight: 700 }}>{ur && c.name_ur ? c.name_ur : c.name_en}</span><span className="num muted" style={{ fontSize: 12 }}>{c.phone}</span></span>
                <span className="num" style={{ fontWeight: 800, color: num(c.balance) > 0 ? "var(--wa)" : "var(--mu)" }}>{rs(c.balance)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

function SaleDone({ sale, onClose }: { sale: any; onClose: () => void }) {
  const { tr, settings } = useApp();
  const w = settings?.receipt_width || "80";
  const lang = settings?.receipt_language || "bi";
  const printReceipt = (width: string) => window.open(`/print/receipt/${sale.id}?w=${width}&lang=${lang}`, "_blank", "noopener,width=420,height=700");
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Enter") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <Modal title={tr("Sale complete", "فروخت مکمل")} sub={sale.number} onClose={onClose}
      footer={<button className="btn pri" onClick={onClose} style={{ flex: 1, height: 50 }}>{tr("New sale", "نئی فروخت")} <span className="kbd">Enter</span></button>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, fontSize: 14 }}>
        <span className="muted">{tr("Total", "کل")}</span><span className="num" style={{ fontWeight: 800 }}>{rs(sale.total, { decimals: true })}</span>
        <span className="muted">{tr("Paid", "ادا شدہ")}</span><span className="num">{rs(sale.paid_total, { decimals: true })}</span>
        {num(sale.change_given) > 0 && <><span className="muted">{tr("Change to give", "واپسی")}</span><span className="num" style={{ fontWeight: 800, color: "var(--ok)", fontSize: 22 }}>{rs(sale.change_given, { decimals: true })}</span></>}
        {num(sale.credit_amount) > 0 && <><span className="muted">{tr("Added to khata", "کھاتہ میں شامل")}</span><span className="num" style={{ fontWeight: 800, color: "var(--wa)" }}>{rs(sale.credit_amount, { decimals: true })}</span></>}
        {sale.customer_balance !== undefined && <><span className="muted">{tr("Khata balance now", "اب کھاتہ بیلنس")}</span><span className="num">{rs(sale.customer_balance, { decimals: true })}</span></>}
      </div>
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn" onClick={() => printReceipt(w === "58" ? "58" : "80")}><Icon name="print" size={16} />{tr("Print receipt", "رسید پرنٹ")} ({w === "58" ? "58" : "80"} mm)</button>
        <button className="btn" onClick={() => printReceipt(w === "58" ? "80" : "58")}>{w === "58" ? "80" : "58"} mm</button>
        <button className="btn" onClick={() => window.open(`/api/sales/${sale.id}/pdf`, "_blank", "noopener")}><Icon name="file" size={16} />A4 PDF</button>
      </div>
      <div className="faint" style={{ fontSize: 12 }}>{tr("Printing opens your browser's print dialog for the installed printer.", "پرنٹنگ براؤزر کے پرنٹ ڈائیلاگ سے انسٹال شدہ پرنٹر پر ہوتی ہے۔")}</div>
    </Modal>
  );
}

function OpenShift({ onOpened }: { onOpened: () => void }) {
  const { tr } = useApp();
  const onErr = useErr();
  const [f, setF] = useState("5000");
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try { await api("shifts/open", { body: { opening_float: f } }); onOpened(); } catch (e) { onErr(e); } finally { setBusy(false); }
  };
  return (
    <main className="content" style={{ display: "grid", placeItems: "center" }}>
      <div className="card" style={{ width: 440, maxWidth: "100%", padding: 28, display: "flex", flexDirection: "column", gap: 14, boxShadow: "var(--sh2)" }}>
        <span className="avatar" style={{ background: "var(--acs)", color: "var(--ac)", width: 52, height: 52 }}><Icon name="clock" size={24} /></span>
        <div><div className="h2" style={{ fontSize: 20 }}>{tr("Open your shift", "اپنی شفٹ کھولیں")}</div>
          <div className="muted" style={{ fontSize: 13.5 }}>{tr("Count the cash in the drawer before the first sale. It is used for the end-of-day cash check.", "پہلی فروخت سے پہلے دراز میں نقد گنیں۔ یہ دن کے اختتام پر نقد کی جانچ میں استعمال ہوتا ہے۔")}</div></div>
        <label className="field">{tr("Opening cash (float)", "ابتدائی نقد")}<input className="input num" inputMode="decimal" value={f} onChange={(e) => setF(e.target.value.replace(/[^\d.]/g, ""))} autoFocus /></label>
        <button className="btn pri" style={{ height: 50 }} onClick={open} disabled={busy}>{tr("Open shift & start billing", "شفٹ کھولیں اور بلنگ شروع کریں")}</button>
      </div>
    </main>
  );
}
