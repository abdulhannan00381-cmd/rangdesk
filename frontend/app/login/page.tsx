"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useApp, type User } from "@/lib/app";

export default function Login() {
  const { setUser, lang, setLang, dark, tr } = useApp();
  const router = useRouter();
  const [u, setU] = useState("");
  const [p, setP] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const user = await api<User>("auth/login", { body: { username: u, password: p } });
      setUser(user);
      router.replace(user.perms.includes("sell") && user.role === "cashier" ? "/billing" : "/dashboard");
    } catch (e) {
      setErr(e instanceof ApiError ? (e.code === "bad_login" ? tr("Wrong username or password.", "یوزرنیم یا پاس ورڈ غلط ہے۔") : e.status === 429 ? tr("Too many attempts. Wait a minute.", "بہت زیادہ کوششیں۔ ایک منٹ انتظار کریں۔") : e.message) : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={"rd" + (dark ? " dark" : "")} dir={lang === "ur" ? "rtl" : "ltr"} lang={lang} style={{ display: "grid", placeItems: "center", padding: 16 }}>
      <div className="loginbg" aria-hidden="true" />
      <div style={{ position: "relative", width: 420, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <div className="row" style={{ gap: 12 }}>
            <span aria-hidden="true" style={{ width: 46, height: 46, borderRadius: 13, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 3, padding: 7, background: "#10211D" }}>
              <i style={{ background: "#00A383", borderRadius: 3 }} /><i style={{ background: "#E0A23A", borderRadius: 3 }} /><i style={{ background: "#D2603A", borderRadius: 3 }} /><i style={{ background: "#EFE8D8", borderRadius: 3 }} />
            </span>
            <div>
              <div style={{ fontWeight: 800, fontSize: 20, fontFamily: "var(--f-lat)", lineHeight: 1.2 }}>RangDesk</div>
              <div className="ur muted" style={{ fontSize: 13 }}>رنگ ڈیسک</div>
            </div>
          </div>
          <div className="seg" role="group" aria-label="Language">
            <button aria-pressed={lang === "en"} onClick={() => setLang("en")} style={{ fontFamily: "var(--f-lat)" }}>English</button>
            <button aria-pressed={lang === "ur"} onClick={() => setLang("ur")} style={{ fontFamily: "var(--f-ur)" }}>اردو</button>
          </div>
        </div>
        <form className="card" onSubmit={submit} style={{ padding: 28, display: "flex", flexDirection: "column", gap: 16, boxShadow: "var(--sh2)" }}>
          <div>
            <div className="h2" style={{ fontSize: 22 }}>{tr("Sign in", "سائن اِن")}</div>
            <div className="muted" style={{ fontSize: 13.5 }}>{tr("Paint shop POS & ERP", "پینٹ شاپ POS اور ERP")}</div>
          </div>
          <label className="field">{tr("Username", "یوزرنیم")}
            <input className="input" autoComplete="username" autoFocus value={u} onChange={(e) => setU(e.target.value)} dir="ltr" aria-invalid={!!err} />
          </label>
          <label className="field">{tr("Password", "پاس ورڈ")}
            <input className="input" type="password" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} dir="ltr" aria-invalid={!!err} />
          </label>
          {err && <div className="err" role="alert">{err}</div>}
          <button className="btn pri" style={{ height: 50, fontSize: 15 }} disabled={busy || !u || !p}>{busy ? tr("Signing in…", "سائن اِن ہو رہا ہے…") : tr("Sign in", "سائن اِن")}</button>
        </form>
        <div className="faint" style={{ fontSize: 12, textAlign: "center" }}>{tr("Runs on your shop's local server. Ask the owner for an account.", "یہ دکان کے لوکل سرور پر چلتا ہے۔ اکاؤنٹ کے لیے مالک سے رابطہ کریں۔")}</div>
      </div>
    </div>
  );
}
