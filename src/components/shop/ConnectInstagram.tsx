"use client";

import { useState } from "react";
import { api } from "../api";
import type { InstagramView } from "../types";

// One tap: Instagram's own login page opens, the shopkeeper logs in and
// presses Allow, and comes back connected. The app never sees the password.
export function ConnectInstagram({ ig, whatsappConnected, demo }: { ig: InstagramView; whatsappConnected: boolean; demo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function disconnect() {
    if (!window.confirm("Stop the bot on Instagram? You can connect again any time.")) return;
    setBusy(true);
    try {
      await api("/api/shop/instagram", "DELETE");
      window.location.reload();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  if (ig.connected) {
    return (
      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Instagram</h2>
          <span className="badge on">Connected</span>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          {ig.username ? `@${ig.username}. ` : ""}The bot answers new Instagram messages within 24 hours. After that, you&apos;ll get a task to reply by hand.
        </p>
        {error && <div className="notice error">{error}</div>}
        <button className="btn secondary small" onClick={disconnect} disabled={busy}>Disconnect</button>
      </div>
    );
  }

  return (
    <div className="card">
      <h2>Connect Instagram</h2>
      <ol className="steps">
        <li>Your Instagram must be a Business or Creator account.</li>
        <li>Press the button, log in to Instagram and press Allow.</li>
      </ol>
      {!whatsappConnected && <p className="small muted">Tip: connect WhatsApp first. Connecting Instagram first can block the WhatsApp step in some cases.</p>}
      {!ig.configured ? (
        <p className="small muted" style={{ marginBottom: 0 }}>Instagram connect isn&apos;t switched on yet. The admin needs to finish the Instagram app setup.</p>
      ) : (
        <a className="btn" href="/api/shop/instagram" onClick={() => setBusy(true)} aria-disabled={busy}>
          {busy ? "Opening Instagram…" : demo ? "Connect Instagram (demo)" : "Connect Instagram"}
        </a>
      )}
    </div>
  );
}
