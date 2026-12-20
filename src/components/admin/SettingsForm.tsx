"use client";

import { useState } from "react";
import { api } from "../api";

export function SettingsForm(props: {
  settings: { model: string; usdToInr: number; hostingMonthlyInr: number; templateCostInr: number };
  models: { id: string; label: string }[];
  status: { label: string; ok: boolean; note: string }[];
}) {
  const [model, setModel] = useState(props.settings.model);
  const [usd, setUsd] = useState(String(props.settings.usdToInr));
  const [hosting, setHosting] = useState(String(props.settings.hostingMonthlyInr));
  const [tpl, setTpl] = useState(String(props.settings.templateCostInr));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { model, usdToInr: Number(usd), hostingMonthlyInr: Number(hosting), templateCostInr: Number(tpl) };
    if (![body.usdToInr, body.hostingMonthlyInr, body.templateCostInr].every((n) => Number.isFinite(n) && n >= 0)) {
      return setMsg({ kind: "error", text: "Enter numbers only." });
    }
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/admin/settings", "PUT", body);
      setMsg({ kind: "ok", text: "Saved." });
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="card">
        <h2>Connections</h2>
        <p className="small muted">These are set in the hosting environment variables (see LOGINS.md), not here.</p>
        <table>
          <tbody>
            {props.status.map((s) => (
              <tr key={s.label}>
                <td>{s.label}</td>
                <td><span className={`badge ${s.ok ? "on" : "warn"}`}>{s.ok ? "Ready" : "Not set"}</span></td>
                <td className="small muted" style={{ whiteSpace: "normal" }}>{s.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="card" onSubmit={save}>
        <h2>Bot and cost settings</h2>
        {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
        <label htmlFor="m" style={{ marginTop: 0 }}>AI model for all shops</label>
        <select id="m" value={model} onChange={(e) => setModel(e.target.value)}>
          {props.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <p className="small muted" style={{ marginTop: 6 }}>Haiku costs about 40 times less than Opus. Use Try the bot on a shop to compare answers.</p>
        <label htmlFor="u">US dollar rate in rupees <span className="hint">Used to turn AI cost into rupees.</span></label>
        <input id="u" type="number" step="0.01" min={1} value={usd} onChange={(e) => setUsd(e.target.value)} />
        <label htmlFor="h">Hosting cost per month (₹) <span className="hint">Shared across shops by how many replies each one had.</span></label>
        <input id="h" type="number" step="1" min={0} value={hosting} onChange={(e) => setHosting(e.target.value)} />
        <label htmlFor="t">Cost of one alert template message (₹) <span className="hint">Meta&apos;s Utility price for alerts sent outside the free 24-hour window.</span></label>
        <input id="t" type="number" step="0.0001" min={0} value={tpl} onChange={(e) => setTpl(e.target.value)} />
        <div style={{ marginTop: 16 }}>
          <button className="btn" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
        </div>
      </form>
    </div>
  );
}
