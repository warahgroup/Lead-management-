"use client";

import { useState } from "react";
import { api } from "../api";

export function SettingsForm(props: {
  settings: { model: string; leadModel: string; usdToInr: number; hostingMonthlyInr: number; templateCostInr: number };
  models: { id: string; label: string }[];
  status: { label: string; ok: boolean; note: string }[];
  ai: { source: "env" | "saved" | "none"; last4: string | null };
  publicDemo: boolean;
}) {
  const [model, setModel] = useState(props.settings.model);
  const [leadModel, setLeadModel] = useState(props.settings.leadModel);
  const [ai, setAi] = useState(props.ai);
  const [key, setKey] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function saveKey(e: React.FormEvent) {
    e.preventDefault();
    setAiBusy(true);
    setAiMsg(null);
    try {
      const r = await api<{ source: "env" | "saved" | "none"; last4: string | null }>("/api/admin/ai-key", "PUT", { key: key.trim() });
      setAi(r);
      setKey("");
      setAiMsg({ kind: "ok", text: "Key checked and saved. The bot now uses the real AI." });
    } catch (err) {
      setAiMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setAiBusy(false);
    }
  }

  async function testKey() {
    setAiBusy(true);
    setAiMsg(null);
    try {
      await api("/api/admin/ai-key", "POST");
      setAiMsg({ kind: "ok", text: "The key works." });
    } catch (err) {
      setAiMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setAiBusy(false);
    }
  }

  async function removeKey() {
    if (!window.confirm("Remove the AI key? The bot goes back to simulated answers.")) return;
    setAiBusy(true);
    try {
      setAi(await api<{ source: "env" | "saved" | "none"; last4: string | null }>("/api/admin/ai-key", "DELETE"));
      setAiMsg({ kind: "ok", text: "Removed." });
    } catch (err) {
      setAiMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setAiBusy(false);
    }
  }
  const [usd, setUsd] = useState(String(props.settings.usdToInr));
  const [hosting, setHosting] = useState(String(props.settings.hostingMonthlyInr));
  const [tpl, setTpl] = useState(String(props.settings.templateCostInr));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { model, leadModel, usdToInr: Number(usd), hostingMonthlyInr: Number(hosting), templateCostInr: Number(tpl) };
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
        <p className="small muted">These are set in the hosting environment variables (see LOGINS.md). The AI key can also be added below.</p>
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

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>AI key</h2>
          <span className={`badge ${ai.source === "none" ? "warn" : "on"}`}>{ai.source === "none" ? "Not added" : `Added, ends ${ai.last4 ?? "…"}`}</span>
        </div>
        <p className="small muted">
          The key from console.anthropic.com (API keys). It&apos;s checked, then kept encrypted. Until it&apos;s added, the bot gives simulated answers from each shop&apos;s information, so everything else can be tried.
        </p>
        {aiMsg && <div className={`notice ${aiMsg.kind}`}>{aiMsg.text}</div>}
        {props.publicDemo && ai.source !== "env" ? (
          <div className="notice warn" style={{ marginBottom: 0 }}>
            This is the public demo, so the key box is off: anyone with the demo login could use your key. It opens once the real database is connected.
          </div>
        ) : ai.source === "env" ? (
          <div className="row">
            <span className="small muted">Set in the hosting settings (ANTHROPIC_API_KEY). Change it there.</span>
            <button className="btn secondary small" onClick={testKey} disabled={aiBusy}>Test the key</button>
          </div>
        ) : (
          <form onSubmit={saveKey}>
            <label htmlFor="k" style={{ marginTop: 0 }}>{ai.source === "saved" ? "Replace the key" : "Paste the key"}</label>
            <input id="k" type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" disabled={aiBusy || key.trim().length < 20}>{aiBusy ? "Checking…" : "Check and save"}</button>
              {ai.source === "saved" && <button type="button" className="btn secondary" onClick={testKey} disabled={aiBusy}>Test the key</button>}
              {ai.source === "saved" && <button type="button" className="btn danger" onClick={removeKey} disabled={aiBusy}>Remove</button>}
            </div>
          </form>
        )}
      </div>

      <form className="card" onSubmit={save}>
        <h2>Bot and cost settings</h2>
        {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
        <label htmlFor="m" style={{ marginTop: 0 }}>AI model for all shops</label>
        <select id="m" value={model} onChange={(e) => setModel(e.target.value)}>
          {props.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        <p className="small muted" style={{ marginTop: 6 }}>Haiku costs about 40 times less than Opus. Use Try the bot on a shop to compare answers.</p>
        <label htmlFor="lm">AI model that reads lead details <span className="hint">Reads the date, place and package from each message. A small, cheap model is enough; the rules check every date anyway.</span></label>
        <select id="lm" value={leadModel} onChange={(e) => setLeadModel(e.target.value)}>
          {props.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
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
