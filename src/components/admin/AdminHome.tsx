"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "../api";

export interface AdminShopRow {
  id: string;
  name: string;
  loginId: string;
  approved: boolean;
  botEnabled: boolean;
  connected: boolean;
  displayPhone: string | null;
  quality: string | null;
  repliesToday: number;
  repliesMonth: number;
  tokensMonth: number;
  costInrMonth: number;
  chargeInrMonth: number;
  customers: number;
}

export interface AlertRow {
  id: string;
  shopId: string | null;
  shopName: string | null;
  message: string;
  createdAt: string;
}

function inr(n: number) {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: n < 100 ? 2 : 0 })}`;
}

export function AdminHome({ shops, alerts, live }: { shops: AdminShopRow[]; alerts: AlertRow[]; live: boolean }) {
  const [rows, setRows] = useState(shops);
  const [openAlerts, setOpenAlerts] = useState(alerts);
  const [showNew, setShowNew] = useState(shops.length === 0);
  const [name, setName] = useState("");
  const [loginId, setLoginId] = useState("");
  const [owner, setOwner] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ loginId: string; password: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState("");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ id: string; loginId: string; password: string }>("/api/admin/shops", "POST", { name, loginId, ownerPhone: owner, approve: true });
      setCreated({ loginId: r.loginId, password: r.password });
      setRows((cur) => [
        { id: r.id, name, loginId: r.loginId, approved: true, botEnabled: true, connected: false, displayPhone: null, quality: null, repliesToday: 0, repliesMonth: 0, tokensMonth: 0, costInrMonth: 0, chargeInrMonth: 0, customers: 0 },
        ...cur,
      ]);
      setName("");
      setLoginId("");
      setOwner("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function patch(id: string, body: Record<string, unknown>) {
    setError("");
    try {
      await api(`/api/admin/shops/${id}`, "PATCH", body);
      setRows((cur) =>
        cur.map((r) => (r.id === id ? { ...r, approved: body.approved ?? r.approved, botEnabled: body.botEnabled ?? r.botEnabled } as AdminShopRow : r)),
      );
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function resolve(id: string) {
    try {
      await api(`/api/admin/alerts/${id}`, "POST");
      setOpenAlerts((cur) => cur.filter((a) => a.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function checkHealth() {
    setChecking(true);
    setCheckMsg("");
    try {
      const r = await api<{ alerts: number }>("/api/admin/health-check", "POST");
      setCheckMsg(r.alerts ? `${r.alerts} number${r.alerts === 1 ? "" : "s"} got worse. See alerts above after reloading.` : "All connected numbers look fine.");
    } catch (err) {
      setCheckMsg((err as Error).message);
    } finally {
      setChecking(false);
    }
  }

  const totals = rows.reduce(
    (s, r) => ({ today: s.today + r.repliesToday, month: s.month + r.repliesMonth, cost: s.cost + r.costInrMonth, charge: s.charge + r.chargeInrMonth }),
    { today: 0, month: 0, cost: 0, charge: 0 },
  );

  return (
    <div>
      {!live && (
        <div className="notice warn">
          Demo mode: WhatsApp and the AI are simulated until the real keys are added. Open a shop and use &quot;Try as a customer&quot; to see the bot work.
        </div>
      )}
      {error && <div className="notice error">{error}</div>}

      {openAlerts.length > 0 && (
        <div className="card">
          <h2>Alerts</h2>
          {openAlerts.map((a) => (
            <div key={a.id} className="doc-row">
              <div style={{ flex: 1 }}>
                <div>{a.shopName ? <b>{a.shopName}: </b> : null}{a.message}</div>
                <div className="small muted">{new Date(a.createdAt).toLocaleString("en-IN")}</div>
              </div>
              <button className="btn secondary small" onClick={() => resolve(a.id)}>Done</button>
            </div>
          ))}
        </div>
      )}

      <div className="stats">
        <div className="stat"><div className="num">{rows.length}</div><div className="lbl">Shops</div></div>
        <div className="stat"><div className="num">{totals.today}</div><div className="lbl">Replies today</div></div>
        <div className="stat"><div className="num">{totals.month}</div><div className="lbl">Replies this month</div></div>
        <div className="stat"><div className="num">{inr(totals.cost)}</div><div className="lbl">AI cost this month</div></div>
        <div className="stat"><div className="num">{inr(totals.charge)}</div><div className="lbl">Cost + 20%</div></div>
      </div>

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Shops</h2>
          <span className="spacer" />
          {live && <button className="btn secondary small" onClick={checkHealth} disabled={checking}>{checking ? "Checking…" : "Check number health"}</button>}
          <button className="btn small" onClick={() => { setShowNew(!showNew); setCreated(null); }}>{showNew ? "Close" : "+ New shop"}</button>
        </div>
        {checkMsg && <p className="small muted" style={{ marginTop: 8 }}>{checkMsg}</p>}

        {showNew && (
          <div className="qa-item" style={{ marginTop: 14 }}>
            {created ? (
              <div>
                <div className="notice ok">Shop created. Send these to the shopkeeper. The password is shown only once; they&apos;ll set their own when they first log in.</div>
                <label>Login ID</label>
                <div className="secret">{created.loginId}</div>
                <label>Temporary password</label>
                <div className="secret">{created.password}</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <button className="btn secondary small" onClick={() => navigator.clipboard?.writeText(`Login ID: ${created.loginId}\nPassword: ${created.password}`)}>Copy both</button>
                  <button className="btn small" onClick={() => setCreated(null)}>Add another</button>
                </div>
              </div>
            ) : (
              <form onSubmit={create}>
                <label htmlFor="sn" style={{ marginTop: 0 }}>Shop name</label>
                <input id="sn" type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
                <label htmlFor="sl">Login ID <span className="hint">Small letters, numbers, dots or dashes. Example: murugan-flowers</span></label>
                <input id="sl" type="text" value={loginId} onChange={(e) => setLoginId(e.target.value.toLowerCase())} autoCapitalize="none" maxLength={40} required />
                <label htmlFor="so">Shopkeeper&apos;s WhatsApp number <span className="hint">For alerts and the evening summary. They can change it later.</span></label>
                <input id="so" type="tel" value={owner} onChange={(e) => setOwner(e.target.value)} maxLength={20} placeholder="98765 43210" />
                <div style={{ marginTop: 14 }}>
                  <button className="btn" disabled={busy}>{busy ? "Creating…" : "Create shop login"}</button>
                </div>
              </form>
            )}
          </div>
        )}

        {rows.length === 0 ? (
          <p className="muted" style={{ marginTop: 14, marginBottom: 0 }}>No shops yet.</p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>Shop</th>
                  <th>WhatsApp</th>
                  <th>Approved</th>
                  <th>Bot</th>
                  <th className="num">Today</th>
                  <th className="num">Month</th>
                  <th className="num hide-sm">Tokens</th>
                  <th className="num">Cost + 20%</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/admin/shops/${r.id}`}><b>{r.name}</b></Link>
                      <div className="small muted">{r.loginId}</div>
                    </td>
                    <td>
                      {r.connected ? <span className="badge on">{r.displayPhone ?? "Connected"}</span> : <span className="badge">Not connected</span>}
                      {r.quality && r.quality !== "GREEN" && <div><span className="badge warn">{r.quality}</span></div>}
                    </td>
                    <td>
                      <label className="toggle">
                        <input type="checkbox" checked={r.approved} onChange={(e) => patch(r.id, { approved: e.target.checked })} aria-label={`Approve ${r.name}`} />
                      </label>
                    </td>
                    <td>
                      <label className="toggle">
                        <input type="checkbox" checked={r.botEnabled} onChange={(e) => patch(r.id, { botEnabled: e.target.checked })} aria-label={`Bot on for ${r.name}`} />
                      </label>
                    </td>
                    <td className="num">{r.repliesToday}</td>
                    <td className="num">{r.repliesMonth}</td>
                    <td className="num hide-sm">{r.tokensMonth.toLocaleString("en-IN")}</td>
                    <td className="num">{inr(r.chargeInrMonth)}</td>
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
