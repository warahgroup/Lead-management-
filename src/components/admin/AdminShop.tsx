"use client";

import { useState } from "react";
import { api } from "../api";
import type { UsageRow } from "../types";
import { ago, prettyNumber } from "../shop/Overview";

export interface AdminShopDetail {
  id: string;
  name: string;
  loginId: string;
  approved: boolean;
  botEnabled: boolean;
  connected: boolean;
  displayPhone: string | null;
  wabaId: string | null;
  ownerPhone: string | null;
  dailyLimit: number;
  masterPrompt: string;
  qaCount: number;
  brochures: number;
  samples: number;
  quality: string | null;
  messagingLimit: string | null;
  createdAt: string;
  connectedAt: string | null;
  category: string;
  igUsername: string | null;
  igConnected: boolean;
  followUpsPaused: { until: string; reason: string } | null;
  templateQuality: Record<string, string>;
  openLeads: number;
  hotLeads: number;
}

interface SimMsg {
  who: "customer" | "shop" | "bot" | "note";
  text: string;
}

export function AdminShop({ shop, usage, demo }: { shop: AdminShopDetail; usage: UsageRow[]; demo: boolean }) {
  const [s, setS] = useState(shop);
  const [name, setName] = useState(shop.name);
  const [limit, setLimit] = useState(String(shop.dailyLimit));
  const [owner, setOwner] = useState(shop.ownerPhone ?? "");
  const [prompt, setPrompt] = useState(shop.masterPrompt);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newPass, setNewPass] = useState<string | null>(null);

  async function save(body: Record<string, unknown>, okText = "Saved.") {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/admin/shops/${s.id}`, "PATCH", body);
      setS((cur) => ({ ...cur, ...(body as Partial<AdminShopDetail>) }));
      setMsg({ kind: "ok", text: okText });
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (!window.confirm(`Make a new temporary password for ${s.name}? Their current password stops working and they'll be logged out.`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ password: string }>(`/api/admin/shops/${s.id}/reset-password`, "POST");
      setNewPass(r.password);
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const typed = window.prompt(`This deletes ${s.name}, its files and all its usage. Type the login ID "${s.loginId}" to confirm.`);
    if (typed === null) return;
    setBusy(true);
    try {
      await api(`/api/admin/shops/${s.id}`, "DELETE", { confirm: typed });
      window.location.href = "/admin";
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
      setBusy(false);
    }
  }

  return (
    <div>
      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}

      <div className="card">
        <div className="row">
          <h1 style={{ margin: 0 }}>{s.name}</h1>
          <span className={`badge ${s.approved ? "on" : "warn"}`}>{s.approved ? "Approved" : "Waiting for approval"}</span>
          <span className={`badge ${s.botEnabled ? "on" : "off"}`}>{s.botEnabled ? "Bot on" : "Bot off"}</span>
        </div>
        <p className="muted small" style={{ marginTop: 6 }}>
          Login ID <b>{s.loginId}</b> · created {new Date(s.createdAt).toLocaleDateString("en-IN")}
          {s.connected ? ` · WhatsApp ${s.displayPhone ?? ""} connected ${s.connectedAt ? new Date(s.connectedAt).toLocaleDateString("en-IN") : ""}` : " · WhatsApp not connected"}
          {s.quality ? ` · quality ${s.quality}` : ""}
          {s.messagingLimit ? ` · limit ${s.messagingLimit}` : ""}
        </p>
        <div className="row">
          <button className="btn secondary small" disabled={busy} onClick={() => save({ approved: !s.approved }, s.approved ? "Approval removed." : "Approved.")}>
            {s.approved ? "Remove approval" : "Approve"}
          </button>
          <button className="btn secondary small" disabled={busy} onClick={() => save({ botEnabled: !s.botEnabled }, s.botEnabled ? "Bot switched off." : "Bot switched on.")}>
            {s.botEnabled ? "Switch bot off" : "Switch bot on"}
          </button>
          <button className="btn secondary small" disabled={busy} onClick={resetPassword}>New password</button>
          <span className="spacer" />
          <button className="btn danger small" disabled={busy} onClick={remove}>Delete shop</button>
        </div>
        <p className="small" style={{ marginTop: 12, marginBottom: 0 }}>
          Sells: <b>{s.category || "not given"}</b>
          {" · "}Instagram: {s.igConnected ? <b>{s.igUsername ? `@${s.igUsername}` : "connected"}</b> : "not connected"}
          {" · "}Open leads: <b>{s.openLeads}</b> ({s.hotLeads} hot)
        </p>
        {Object.keys(s.templateQuality).length > 0 && (
          <p className="small muted" style={{ marginBottom: 0 }}>
            Follow-up templates: {Object.entries(s.templateQuality).map(([n, q]) => `${n} ${q}`).join(", ")}
          </p>
        )}
        {s.followUpsPaused && (
          <div className="notice warn" style={{ marginTop: 12, marginBottom: 0 }}>
            Follow-ups paused until {new Date(s.followUpsPaused.until).toLocaleString("en-IN")} ({s.followUpsPaused.reason}).{" "}
            <button className="btn secondary small" disabled={busy} onClick={() => save({ resumeFollowUps: true, followUpsPaused: null } as Record<string, unknown>, "Follow-ups resumed.")}>
              Resume now
            </button>
          </div>
        )}
        {newPass && (
          <div style={{ marginTop: 12 }}>
            <div className="notice ok">New temporary password (shown once). The shopkeeper sets their own after logging in.</div>
            <div className="secret">{newPass}</div>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Settings</h2>
        <label htmlFor="n" style={{ marginTop: 0 }}>Shop name</label>
        <input id="n" type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        <label htmlFor="l">Bot replies per customer per day <span className="hint">1 to 200. Usually 20 to 30.</span></label>
        <input id="l" type="number" min={1} max={200} value={limit} onChange={(e) => setLimit(e.target.value)} />
        <label htmlFor="o">Shopkeeper&apos;s WhatsApp number</label>
        <input id="o" type="tel" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={20} />
        <div style={{ marginTop: 14 }}>
          <button className="btn" disabled={busy}
            onClick={() => {
              const n = Number(limit);
              if (!Number.isInteger(n) || n < 1 || n > 200) return setMsg({ kind: "error", text: "Replies per day must be a whole number from 1 to 200." });
              void save({ name: name.trim(), dailyLimit: n, ownerPhone: owner });
            }}>
            Save settings
          </button>
        </div>
      </div>

      <div className="card">
        <h2>Master prompt</h2>
        <p className="small muted">
          {s.qaCount} common question{s.qaCount === 1 ? "" : "s"} · {s.brochures} brochure{s.brochures === 1 ? "" : "s"} · {s.samples} sample photo{s.samples === 1 ? "" : "s"}
        </p>
        <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={20000} aria-label="Master prompt" />
        <div style={{ marginTop: 14 }}>
          <button className="btn" disabled={busy || prompt === s.masterPrompt} onClick={() => save({ masterPrompt: prompt })}>Save master prompt</button>
        </div>
      </div>

      {demo && s.connected && <Simulator shopId={s.id} />}

      <div className="card">
        <h2>Customer chats</h2>
        <p className="small muted">Counts only. No chat text is stored.</p>
        {usage.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>No chats yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Today</th>
                  <th className="num">Month</th>
                  <th className="num">Tokens</th>
                  <th className="num">Passed to shop</th>
                  <th>Last message</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((u) => (
                  <tr key={u.number}>
                    <td>{prettyNumber(u.number)} {u.optedOut && <span className="badge off">Stopped</span>}</td>
                    <td className="num">{u.repliesToday}</td>
                    <td className="num">{u.repliesMonth}</td>
                    <td className="num">{u.tokensMonth.toLocaleString("en-IN")}</td>
                    <td className="num">{u.handoffsMonth}</td>
                    <td>{ago(u.lastSeen)}</td>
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

/** Demo only: act as a customer or as the shopkeeper and see what the live bot would send. */
function Simulator({ shopId }: { shopId: string }) {
  const [from, setFrom] = useState("98400 12345");
  const [text, setText] = useState("");
  const [log, setLog] = useState<SimMsg[]>([]);
  const [busy, setBusy] = useState(false);

  async function run(kind: "text" | "media" | "shopkeeper") {
    if (kind === "text" && !text.trim()) return;
    setBusy(true);
    const mine: SimMsg =
      kind === "text" ? { who: "customer", text } : kind === "media" ? { who: "customer", text: "📷 (sends a photo)" } : { who: "shop", text: "✍️ (shopkeeper replies by hand)" };
    setLog((l) => [...l, mine]);
    try {
      const r = await api<{ outcome: string; customer: string; sent: { kind: string; to: string; text?: string; filename?: string; name?: string }[] }>(
        "/api/admin/simulate",
        "POST",
        { shopId, from, kind, text },
      );
      const toCustomer = r.sent.filter((m) => m.to === r.customer);
      const others = r.sent.filter((m) => m.to !== r.customer);
      const lines: SimMsg[] = toCustomer.map((m) => ({
        who: "bot",
        text: m.kind === "text" ? m.text ?? "" : m.kind === "image" ? "🖼️ (sample photo)" : m.kind === "document" ? `📄 ${m.filename}` : `(${m.kind})`,
      }));
      if (others.length) lines.push({ who: "note", text: `Alert sent to the shopkeeper: ${others[0].text ?? "(template message)"}` });
      if (toCustomer.length === 0) lines.push({ who: "note", text: `No reply (${r.outcome.replace(/_/g, " ")}).` });
      setLog((l) => [...l, ...lines]);
      if (kind === "text") setText("");
    } catch (err) {
      setLog((l) => [...l, { who: "note", text: (err as Error).message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Try as a customer (demo)</h2>
      <p className="small muted">Runs the real bot rules: hours, daily limit, STOP, 30-minute pause and photos. Messages aren&apos;t sent anywhere.</p>
      <label htmlFor="sf" style={{ marginTop: 0 }}>Customer number</label>
      <input id="sf" type="tel" value={from} onChange={(e) => setFrom(e.target.value)} maxLength={20} />
      <div className="chat" style={{ marginTop: 12, minHeight: 200 }}>
        {log.length === 0 && <div className="bubble sys">Send a message to start.</div>}
        {log.map((m, i) => (
          <div key={i} className={`bubble ${m.who === "customer" ? "me" : m.who === "note" ? "sys" : m.who === "shop" ? "sys" : "bot"}`}>{m.text}</div>
        ))}
      </div>
      <form className="chat-input" onSubmit={(e) => { e.preventDefault(); void run("text"); }}>
        <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Customer message" maxLength={2000} aria-label="Customer message" />
        <button className="btn" disabled={busy || !text.trim()}>Send</button>
      </form>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn secondary small" disabled={busy} onClick={() => run("media")}>Customer sends a photo</button>
        <button className="btn secondary small" disabled={busy} onClick={() => run("shopkeeper")}>Shopkeeper replies by hand</button>
      </div>
    </div>
  );
}
