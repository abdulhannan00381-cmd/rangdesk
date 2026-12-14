// Numbers always use Latin digits (common in Pakistani retail, and what thermal printers render reliably).
const TZ = "Asia/Karachi";

export function num(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
}

export function rs(v: unknown, opts: { decimals?: boolean; sign?: boolean } = {}) {
  const n = num(v);
  const abs = Math.abs(n);
  const hasFraction = Math.round(abs * 100) % 100 !== 0;
  const s = abs.toLocaleString("en-PK", { minimumFractionDigits: opts.decimals && hasFraction ? 2 : 0, maximumFractionDigits: opts.decimals ? 2 : 0 });
  const sign = n < 0 ? "−" : opts.sign && n > 0 ? "+" : "";
  return `${sign}Rs ${s}`;
}

export function compact(v: unknown) {
  const n = num(v);
  const a = Math.abs(n);
  const t = (x: number, d: number) => x.toFixed(d).replace(/\.0+$/, "");
  if (a >= 10000000) return `${t(n / 10000000, a >= 100000000 ? 0 : 2)} Cr`;
  if (a >= 100000) return `${t(n / 100000, 1)} L`;
  if (a >= 1000) return `${(n / 1000).toFixed(0)}k`;
  return String(Math.round(n));
}

export function qty(v: unknown) {
  const n = num(v);
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, "");
}

export function date(v: string | Date | null | undefined, withTime = false) {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleString("en-GB", { timeZone: TZ, day: "2-digit", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) });
}

export function time(v: string | Date | null | undefined) {
  if (!v) return "";
  const d = typeof v === "string" ? new Date(v) : v;
  return d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
}

export function todayISO() {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

export function isoDaysAgo(days: number) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

export function monthStartISO() {
  return todayISO().slice(0, 8) + "01";
}

export function pct(v: unknown, digits = 1) {
  return `${num(v).toFixed(digits)}%`;
}

export function isLight(hex?: string) {
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return true;
  const v = parseInt(hex.slice(1), 16);
  return ((v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000 > 205;
}

export const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_UR = ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"];
