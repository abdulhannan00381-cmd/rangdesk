"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Shell } from "@/components/Shell";
import { api, ApiError } from "@/lib/api";
import { useApp, type User } from "@/lib/app";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, setUser } = useApp();
  const router = useRouter();
  const [state, setState] = useState<"checking" | "ok" | "offline">(user ? "ok" : "checking");

  useEffect(() => {
    if (user) { setState("ok"); return; }
    api<User>("auth/me")
      .then((u) => { setUser(u); setState("ok"); })
      .catch((e) => {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) router.replace("/login");
        else setState("offline");
      });
  }, [user, setUser, router]);

  if (state === "offline")
    return (
      <div className="rd" style={{ display: "grid", placeItems: "center" }}>
        <div className="card pad" style={{ maxWidth: 420, textAlign: "center" }}>
          <div className="h2">Cannot reach the shop server · سرور سے رابطہ نہیں</div>
          <p className="muted">Check that the server PC is on and connected, then retry.</p>
          <button className="btn pri" onClick={() => location.reload()}>Retry · دوبارہ</button>
        </div>
      </div>
    );
  return <Shell>{state === "ok" ? children : null}</Shell>;
}
