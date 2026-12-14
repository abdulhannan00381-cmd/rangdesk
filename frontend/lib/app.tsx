"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "./api";

export type User = { id: number; username: string; name: string; name_ur: string; role: string; language: "en" | "ur"; theme: string; perms: string[] };
export type Settings = Record<string, any> & { locations: { id: number; code: string; name_en: string; name_ur: string; kind: string }[] };
export type Toast = { id: number; kind: "ok" | "err" | "info"; text: string };
type Approval = { username: string; password: string };

type Ctx = {
  user: User | null;
  setUser: (u: User | null) => void;
  settings: Settings | null;
  reloadSettings: () => void;
  lang: "en" | "ur";
  setLang: (l: "en" | "ur") => void;
  dark: boolean;
  toggleTheme: () => void;
  tr: (en: string, ur: string) => string;
  can: (perm: string) => boolean;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  /** Runs fn; if the server says a manager must approve, asks for manager credentials and retries once with them. */
  withApproval: <T>(fn: (approval?: Approval) => Promise<T>) => Promise<T>;
  approvalReq: { perm: string; resolve: (a: Approval | null) => void } | null;
  shiftTick: number;
  bumpShift: () => void;
};

const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [lang, setLangState] = useState<"en" | "ur">("en");
  const [dark, setDark] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [approvalReq, setApprovalReq] = useState<Ctx["approvalReq"]>(null);
  const [shiftTick, setShiftTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    try {
      const l = localStorage.getItem("rd-lang");
      if (l === "en" || l === "ur") setLangState(l);
      const d = localStorage.getItem("rd-dark");
      if (d !== null) setDark(d === "1");
      else setDark(window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false);
    } catch {}
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
    document.body.style.background = dark ? "#0C1110" : "#F2EFE8";
  }, [lang, dark]);

  const setUser = useCallback((u: User | null) => {
    setUserState(u);
    if (u) {
      const stored = typeof window !== "undefined" ? localStorage.getItem("rd-lang") : null;
      if (!stored && (u.language === "en" || u.language === "ur")) setLangState(u.language);
    }
  }, []);

  const reloadSettings = useCallback(() => {
    api<Settings>("settings").then(setSettings).catch(() => {});
  }, []);
  useEffect(() => {
    if (user) reloadSettings();
  }, [user, reloadSettings]);

  const setLang = useCallback((l: "en" | "ur") => {
    setLangState(l);
    try {
      localStorage.setItem("rd-lang", l);
    } catch {}
    api("auth/me", { method: "PATCH", body: { language: l } }).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setDark((d) => {
      try {
        localStorage.setItem("rd-dark", d ? "0" : "1");
      } catch {}
      api("auth/me", { method: "PATCH", body: { theme: d ? "light" : "dark" } }).catch(() => {});
      return !d;
    });
  }, []);

  const toast = useCallback((text: string, kind: Toast["kind"] = "info") => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "err" ? 7000 : 4000);
  }, []);

  const tr = useCallback((en: string, ur: string) => (lang === "ur" ? ur : en), [lang]);
  const can = useCallback((p: string) => !!user?.perms.includes(p), [user]);

  const withApproval = useCallback(async <T,>(fn: (approval?: Approval) => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof ApiError && e.code === "approval_required") {
        const creds = await new Promise<Approval | null>((resolve) => setApprovalReq({ perm: String(e.data.perm || ""), resolve }));
        setApprovalReq(null);
        if (!creds) throw new ApiError(0, "Cancelled", "cancelled");
        return await fn(creds);
      }
      throw e;
    }
  }, []);

  const value = useMemo<Ctx>(
    () => ({ user, setUser, settings, reloadSettings, lang, setLang, dark, toggleTheme, tr, can, toast, toasts, withApproval, approvalReq,
      shiftTick, bumpShift: () => setShiftTick((x) => x + 1) }),
    [user, setUser, settings, reloadSettings, lang, setLang, dark, toggleTheme, tr, can, toast, toasts, withApproval, approvalReq, shiftTick],
  );
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside AppProvider");
  return c;
}

/** Small data hook: refetches when path changes; reload() refetches on demand. */
export function useApi<T = any>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api<T>(path)
      .then((d) => {
        if (alive) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => alive && setError(e instanceof ApiError ? e : new ApiError(0, String(e))))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, loading, reload: () => setTick((t) => t + 1), setData };
}

/** Shows a friendly toast for an API error; returns the message. */
export function useErr() {
  const { toast } = useApp();
  return useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "cancelled") return "";
      const msg = e instanceof ApiError ? e.message : "Something went wrong.";
      toast(msg, "err");
      return msg;
    },
    [toast],
  );
}
