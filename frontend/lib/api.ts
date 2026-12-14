"use client";

export class ApiError extends Error {
  status: number;
  code: string;
  data: Record<string, unknown>;
  constructor(status: number, message: string, code = "error", data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function csrfToken(): string {
  const m = typeof document !== "undefined" ? document.cookie.match(/(?:^|;\s*)csrftoken=([^;]+)/) : null;
  return m ? decodeURIComponent(m[1]) : "";
}

let csrfReady: Promise<unknown> | null = null;
export function ensureCsrf() {
  if (!csrfToken()) {
    csrfReady = csrfReady || fetch("/api/auth/csrf", { credentials: "same-origin" });
    return csrfReady;
  }
  return Promise.resolve();
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export async function api<T = any>(path: string, opts: { method?: Method; body?: unknown; form?: FormData } = {}): Promise<T> {
  const method = opts.method || (opts.body !== undefined || opts.form ? "POST" : "GET");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") {
    await ensureCsrf();
    headers["X-CSRFToken"] = csrfToken();
  }
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(`/api/${path.replace(/^\//, "")}`, { method, headers, body, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError(0, "Cannot reach the shop server. Check the network cable / Wi-Fi and try again.", "offline");
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || (res.status >= 500 ? "Server error. Nothing was saved; please try again." : `Request failed (${res.status})`);
    throw new ApiError(res.status, String(msg), (data && data.code) || (res.status === 403 ? "forbidden" : "error"), data || {});
  }
  return data as T;
}

/** Opens a server-generated file (PDF/CSV/XLSX) in a new tab or downloads it. */
export function openFile(path: string) {
  window.open(`/api/${path.replace(/^\//, "")}`, "_blank", "noopener");
}

export function newRef(prefix = "web") {
  const rnd = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${rnd}`;
}

export type Page<T> = { count: number; next: string | null; previous: string | null; results: T[] };
