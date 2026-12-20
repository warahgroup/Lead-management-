"use client";

import { useState } from "react";
import { api } from "./api";

export function LoginForm({ as, demoHint }: { as: "shop" | "admin"; demoHint?: { loginId: string; password: string } }) {
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ next: string }>("/api/auth/login", "POST", { as, loginId, password });
      window.location.href = r.next;
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {error && <div className="notice error" role="alert">{error}</div>}
      <label htmlFor="loginId">Login ID</label>
      <input id="loginId" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false}
        value={loginId} onChange={(e) => setLoginId(e.target.value)} required />
      <label htmlFor="password">Password</label>
      <input id="password" type="password" autoComplete="current-password"
        value={password} onChange={(e) => setPassword(e.target.value)} required />
      <div style={{ marginTop: 18 }}>
        <button className="btn block" disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
      </div>
      {demoHint && (
        <p className="muted small" style={{ marginTop: 14 }}>
          Demo login: <b>{demoHint.loginId}</b> / <b>{demoHint.password}</b>
        </p>
      )}
    </form>
  );
}
