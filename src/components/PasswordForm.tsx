"use client";

import { useState } from "react";
import { api } from "./api";

export function PasswordForm({ first }: { first: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (next.length < 10) return setError("Use at least 10 characters.");
    if (next !== again) return setError("The two new passwords don't match.");
    setBusy(true);
    try {
      await api("/api/shop/password", "POST", { current, next });
      window.location.href = "/shop";
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {error && <div className="notice error" role="alert">{error}</div>}
      <label htmlFor="cur">{first ? "Password you were given" : "Current password"}</label>
      <input id="cur" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      <label htmlFor="new">New password <span className="hint">At least 10 characters. Easy for you, hard for others to guess.</span></label>
      <input id="new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
      <label htmlFor="again">New password again</label>
      <input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} required />
      <div style={{ marginTop: 18 }}>
        <button className="btn block" disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
      </div>
    </form>
  );
}
