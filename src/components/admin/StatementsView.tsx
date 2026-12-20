"use client";

import { useState } from "react";
import { api } from "../api";

export interface StatementView {
  shopId: string;
  shopName: string;
  replies: number;
  tokens: number;
  llm: number;
  alerts: number;
  hosting: number;
  subtotal: number;
  markup: number;
  total: number;
  free: boolean;
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function StatementsView({ month, rows, savedAt }: { month: string; rows: StatementView[]; savedAt: string | null }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [saved, setSaved] = useState(savedAt);

  async function saveMonth() {
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/admin/statements", "POST", { month });
      setSaved(new Date().toISOString());
      setMsg({ kind: "ok", text: "Statement saved for this month." });
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const sum = rows.reduce((s, r) => s + r.total, 0);

  return (
    <div>
      <div className="card">
        <form className="row" method="get">
          <label htmlFor="mo" style={{ margin: 0 }}>Month</label>
          <input id="mo" name="month" type="month" defaultValue={month} style={{ width: 180 }} />
          <button className="btn secondary small">Show</button>
          <span className="spacer" />
          <a className="btn secondary small" href={`/api/admin/statements/csv?month=${month}`}>Download CSV</a>
          <button type="button" className="btn small" onClick={saveMonth} disabled={busy}>{busy ? "Saving…" : "Save statement"}</button>
        </form>
        <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
          Total = (AI cost + alert messages + hosting share) + 20%. A shop&apos;s first month is free. Collect payment offline; nothing is charged here.
          {saved ? ` Last saved ${new Date(saved).toLocaleString("en-IN")}.` : ""}
        </p>
      </div>
      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
      <div className="card">
        <div className="row"><h2 style={{ margin: 0 }}>Statements</h2><span className="spacer" /><b>{inr(sum)}</b></div>
        {rows.length === 0 ? (
          <p className="muted" style={{ marginTop: 10, marginBottom: 0 }}>No usage in this month.</p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>Shop</th>
                  <th className="num">Replies</th>
                  <th className="num hide-sm">Tokens</th>
                  <th className="num">AI</th>
                  <th className="num hide-sm">Alerts</th>
                  <th className="num hide-sm">Hosting</th>
                  <th className="num">+20%</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.shopId}>
                    <td>{r.shopName} {r.free && <span className="badge on">First month free</span>}</td>
                    <td className="num">{r.replies}</td>
                    <td className="num hide-sm">{r.tokens.toLocaleString("en-IN")}</td>
                    <td className="num">{inr(r.llm)}</td>
                    <td className="num hide-sm">{inr(r.alerts)}</td>
                    <td className="num hide-sm">{inr(r.hosting)}</td>
                    <td className="num">{inr(r.markup)}</td>
                    <td className="num"><b>{inr(r.total)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
