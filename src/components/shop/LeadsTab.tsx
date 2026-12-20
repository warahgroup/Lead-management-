"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import type { FollowUpView, LeadSettingsView, LeadStage, LeadView } from "../types";
import { ago } from "./Overview";
import { ChannelBadge, TempBadge, inr, leadLine, leadTitle, relTime, stageLabel, whenLabel } from "./leadUi";

type Filter = "open" | "hot" | "new" | "qualified" | "quoted" | "won" | "lost";

const LOST_REASONS = ["Price", "Date taken", "Went elsewhere", "No reply", "Not interested", "Other"] as const;

export function LeadsTab(props: {
  leads: LeadView[];
  setLeads: (f: (cur: LeadView[]) => LeadView[]) => void;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  settings: LeadSettingsView;
  setFollowUps: (f: FollowUpView[]) => void;
}) {
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");
  const { leads } = props;

  const isOpen = (l: LeadView) => l.stage === "new" || l.stage === "qualified" || l.stage === "quoted";
  const counts = useMemo(
    () => ({
      open: leads.filter(isOpen).length,
      hot: leads.filter((l) => isOpen(l) && l.temperature === "hot").length,
      new: leads.filter((l) => l.stage === "new").length,
      qualified: leads.filter((l) => l.stage === "qualified").length,
      quoted: leads.filter((l) => l.stage === "quoted").length,
      won: leads.filter((l) => l.stage === "won").length,
      lost: leads.filter((l) => l.stage === "lost").length,
    }),
    [leads],
  );

  const shown = leads.filter((l) => {
    if (filter === "open" && !isOpen(l)) return false;
    if (filter === "hot" && !(isOpen(l) && l.temperature === "hot")) return false;
    if (!["open", "hot"].includes(filter) && l.stage !== filter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      return [l.name, l.contactLabel, l.eventType, l.place, l.package].some((x) => x?.toLowerCase().includes(q));
    }
    return true;
  });

  const open = props.openId ? leads.find((l) => l.id === props.openId) : null;
  if (open) {
    return (
      <LeadDetail
        lead={open}
        settings={props.settings}
        onBack={() => props.setOpenId(null)}
        onChange={(l) => props.setLeads((cur) => cur.map((x) => (x.id === l.id ? l : x)))}
        onDeleted={(id) => {
          props.setLeads((cur) => cur.filter((x) => x.id !== id));
          props.setOpenId(null);
        }}
        setFollowUps={props.setFollowUps}
      />
    );
  }

  const chips: { id: Filter; label: string }[] = [
    { id: "open", label: "Open" },
    { id: "hot", label: "Hot" },
    { id: "new", label: "New" },
    { id: "qualified", label: "Qualified" },
    { id: "quoted", label: "Quoted" },
    { id: "won", label: "Won" },
    { id: "lost", label: "Lost" },
  ];

  return (
    <div className="card">
      <div className="row" style={{ marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>Leads</h2>
        <span className="spacer" />
        <input type="text" placeholder="Search name, event, place" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 240 }} aria-label="Search leads" />
      </div>
      <div className="chips" role="tablist" aria-label="Filter leads">
        {chips.map((c) => (
          <button key={c.id} className={`chip ${filter === c.id ? "active" : ""}`} onClick={() => setFilter(c.id)} aria-pressed={filter === c.id}>
            {c.label}
            <span className="count">{counts[c.id]}</span>
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="muted" style={{ marginBottom: 0 }}>
          {leads.length === 0
            ? "No leads yet. Every new customer who messages you on WhatsApp or Instagram shows up here, with what the bot learned about them."
            : "No leads here."}
        </p>
      ) : (
        <div>
          {shown.map((l) => (
            <div key={l.id} className="lead-row" onClick={() => props.setOpenId(l.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && props.setOpenId(l.id)}>
              <div className={`score ${l.temperature}`} title={`Score ${l.score} of 100`}>{l.score}</div>
              <div className="lead-main">
                <div className="row" style={{ gap: 6 }}>
                  <span className="lead-name">{leadTitle(l)}</span>
                  <TempBadge t={l.temperature} />
                  <ChannelBadge channel={l.channel} />
                  {l.stage !== "new" && <span className="badge">{stageLabel(l.stage)}</span>}
                  {l.optedOut && <span className="badge off">Sent STOP</span>}
                </div>
                <div className="lead-meta">{leadLine(l)}</div>
                <div className="lead-why">
                  {l.stage === "won" && l.wonAmount !== null ? `Won ${inr(l.wonAmount)} · ` : ""}
                  {l.stage === "lost" && l.lostReason ? `Lost: ${l.lostReason} · ` : ""}
                  {l.reasons.filter((r) => r.points > 0).slice(0, 2).map((r) => r.text).join(" · ") || (l.lastInboundAt ? `Last message ${ago(l.lastInboundAt)}` : "")}
                </div>
              </div>
              {l.phone && l.temperature === "hot" && isOpen(l) && (
                <a className="btn small" href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()}>Call</a>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
        Only the lead card and a short summary are saved, never the chat. Lost and cold leads are deleted after 90 days.
      </p>
    </div>
  );
}

function LeadDetail(props: {
  lead: LeadView;
  settings: LeadSettingsView;
  onBack: () => void;
  onChange: (l: LeadView) => void;
  onDeleted: (id: string) => void;
  setFollowUps: (f: FollowUpView[]) => void;
}) {
  const l = props.lead;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"view" | "won" | "lost" | "edit">("view");
  const [amount, setAmount] = useState("");
  const [edit, setEdit] = useState({ name: l.name ?? "", eventType: l.eventType ?? "", eventDate: l.eventDate ?? "", place: l.place ?? "", package: l.package ?? "" });
  const [fus, setFus] = useState<FollowUpView[] | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ followUps: FollowUpView[] }>(`/api/shop/leads/${l.id}`)
      .then((r) => alive && setFus(r.followUps))
      .catch(() => alive && setFus([]));
    return () => {
      alive = false;
    };
  }, [l.id, l.stage]);

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const r = await api<{ lead: LeadView }>(`/api/shop/leads/${l.id}`, "PATCH", body);
      props.onChange(r.lead);
      setMode("view");
      api<{ followUps: FollowUpView[] }>("/api/shop/followups").then((x) => props.setFollowUps(x.followUps)).catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete the lead card for ${leadTitle(l)}? This can't be undone.`)) return;
    setBusy(true);
    try {
      await api(`/api/shop/leads/${l.id}`, "DELETE");
      props.onDeleted(l.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const open = l.stage === "new" || l.stage === "qualified" || l.stage === "quoted";
  const waLink = l.phone ? `https://wa.me/${l.phone.replace(/\D/g, "")}` : null;
  const dateNote: Record<string, string> = { free: "You're free", booked: "Already booked", rush: "Short notice", invalid: "Date unclear", unknown: "" };

  return (
    <div>
      <p className="small" style={{ marginTop: 0 }}>
        <a href="#" onClick={(e) => { e.preventDefault(); props.onBack(); }}>← All leads</a>
      </p>
      <div className="card">
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className={`score ${l.temperature}`}>{l.score}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="row" style={{ gap: 6 }}>
              <h2 style={{ margin: 0 }}>{leadTitle(l)}</h2>
              <TempBadge t={l.temperature} />
              <span className="badge">{stageLabel(l.stage)}</span>
            </div>
            <div className="lead-meta">
              <ChannelBadge channel={l.channel} /> {l.channel === "whatsapp" ? l.contactLabel : ""}
              {l.lastInboundAt ? ` · last message ${ago(l.lastInboundAt)}` : ""}
            </div>
          </div>
        </div>

        {l.optedOut && <div className="notice error" style={{ marginTop: 12 }}>This customer sent STOP. No messages go to them until they write again with START.</div>}
        {!l.optedOut && l.followUpsStopped && <div className="notice warn" style={{ marginTop: 12 }}>The customer said &quot;not now&quot;, so the bot won&apos;t follow up.</div>}
        {l.replyByHandUntil && open && (
          <div className="notice warn" style={{ marginTop: 12 }}>
            Instagram: only a person can reply after 24 hours. You can reply by hand until {whenLabel(l.replyByHandUntil)} ({relTime(l.replyByHandUntil)}).
          </div>
        )}

        <div className="row" style={{ marginTop: 14 }}>
          {l.phone && <a className="btn" href={`tel:${l.phone}`}>Call</a>}
          {waLink && <a className="btn secondary" href={waLink} target="_blank" rel="noopener noreferrer">Open WhatsApp chat</a>}
          {l.channel === "instagram" && <a className="btn secondary" href="https://www.instagram.com/direct/inbox/" target="_blank" rel="noopener noreferrer">Open Instagram inbox</a>}
        </div>

        {mode === "edit" ? (
          <div style={{ marginTop: 12 }}>
            <div className="grid2">
              <div><label htmlFor="en">Name</label><input id="en" type="text" maxLength={40} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
              <div>
                <label htmlFor="ee">Event</label>
                <input id="ee" type="text" list="event-types" maxLength={40} value={edit.eventType} onChange={(e) => setEdit({ ...edit, eventType: e.target.value })} />
                <datalist id="event-types">{props.settings.eventTypes.map((t) => <option key={t} value={t} />)}</datalist>
              </div>
              <div><label htmlFor="ed">Event date</label><input id="ed" type="date" value={edit.eventDate} onChange={(e) => setEdit({ ...edit, eventDate: e.target.value })} style={{ width: "100%", padding: 12, border: "1px solid #cdd4d0", borderRadius: 10, font: "inherit" }} /></div>
              <div><label htmlFor="ep">Hall or area</label><input id="ep" type="text" maxLength={80} value={edit.place} onChange={(e) => setEdit({ ...edit, place: e.target.value })} /></div>
              <div>
                <label htmlFor="ek">Package</label>
                <select id="ek" value={edit.package} onChange={(e) => setEdit({ ...edit, package: e.target.value })}>
                  <option value="">Not known</option>
                  {props.settings.packages.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                </select>
              </div>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn" disabled={busy} onClick={() => patch({ fields: { ...edit, eventDate: edit.eventDate || null } })}>{busy ? "Saving…" : "Save details"}</button>
              <button className="btn secondary" onClick={() => setMode("view")}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <div className="facts" style={{ marginTop: 14 }}>
              <div className="fact"><div className="k">Event</div><div className="v">{l.eventType ?? "—"}</div></div>
              <div className="fact"><div className="k">Date</div><div className="v">{l.eventDateLabel ?? "—"}{l.eventDateLabel && dateNote[l.dateStatus] ? <span className="small muted"> · {dateNote[l.dateStatus]}</span> : null}</div></div>
              <div className="fact"><div className="k">Hall or area</div><div className="v">{l.place ?? "—"}</div></div>
              <div className="fact"><div className="k">Package</div><div className="v">{l.package ?? "—"}{l.budget ? <span className="small muted"> · {inr(l.budget)}</span> : null}</div></div>
              {l.decideByLabel && <div className="fact"><div className="k">Deciding by</div><div className="v">{l.decideByLabel}</div></div>}
              {l.wonAmount !== null && <div className="fact"><div className="k">Won for</div><div className="v">{inr(l.wonAmount)}</div></div>}
            </div>
            <button className="btn secondary small" style={{ marginTop: 6 }} onClick={() => setMode("edit")}>Correct details</button>
          </>
        )}
      </div>

      {l.summary && (
        <div className="card">
          <h3>Summary</h3>
          <div className="summary">{l.summary}</div>
        </div>
      )}

      <div className="card">
        <h3>Why it scored {l.score}</h3>
        {l.reasons.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0 }}>Nothing known yet. The score grows as the customer answers the bot&apos;s questions.</p>
        ) : (
          <ul className="reasons">
            {l.reasons.map((r, i) => (
              <li key={i}>
                <span className={`pts ${r.points >= 0 ? "plus" : "minus"}`}>{r.points > 0 ? `+${r.points}` : r.points}</span>
                <span>{r.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="card">
        <h3>Move this lead</h3>
        {error && <div className="notice error">{error}</div>}
        {mode === "won" ? (
          <div>
            <label htmlFor="amt" style={{ marginTop: 0 }}>Order amount (₹) <span className="hint">Optional. Helps you see what the bot brings in.</span></label>
            <input id="amt" type="number" min={0} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" disabled={busy} onClick={() => patch({ stage: "won", wonAmount: amount ? Number(amount) : null })}>Mark as won</button>
              <button className="btn secondary" onClick={() => setMode("view")}>Cancel</button>
            </div>
          </div>
        ) : mode === "lost" ? (
          <div>
            <p className="small muted" style={{ marginTop: 0 }}>Why was it lost?</p>
            <div className="chips">
              {LOST_REASONS.map((r) => (
                <button key={r} className="chip" disabled={busy} onClick={() => patch({ stage: "lost", lostReason: r })}>{r}</button>
              ))}
            </div>
            <button className="btn secondary small" onClick={() => setMode("view")}>Cancel</button>
          </div>
        ) : open ? (
          <div className="row">
            {l.stage !== "quoted" && <button className="btn secondary" disabled={busy} onClick={() => patch({ stage: "quoted" })}>Quoted</button>}
            <button className="btn" disabled={busy} onClick={() => setMode("won")}>Won</button>
            <button className="btn danger" disabled={busy} onClick={() => setMode("lost")}>Lost</button>
          </div>
        ) : (
          <div className="row">
            <span className="muted">This lead is {stageLabel(l.stage).toLowerCase()}{l.lostReason ? ` (${l.lostReason})` : ""}.</span>
            <button className="btn secondary small" disabled={busy} onClick={() => patch({ stage: "qualified" as LeadStage })}>Reopen</button>
          </div>
        )}
        <p className="small muted" style={{ marginBottom: 0, marginTop: 12 }}>
          Won and lost leads get no more follow-ups. {l.stage === "won" ? "Won leads keep only the name, event and amount." : ""}
          {l.deleteAfter ? ` This card is deleted on ${new Date(l.deleteAfter).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} unless the customer writes again.` : ""}
        </p>
      </div>

      <div className="card">
        <h3>Follow-ups for this lead</h3>
        {fus === null ? (
          <p className="muted small">Loading…</p>
        ) : fus.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0 }}>None planned.</p>
        ) : (
          fus.map((f) => (
            <div key={f.id} className="task">
              <div style={{ flex: 1 }}>
                <div>{followUpTitle(f)}</div>
                <div className="when">{f.status === "planned" ? `${whenLabel(f.dueAt)} (${relTime(f.dueAt)})` : `${statusLabel(f.status)}${f.reason ? `: ${f.reason}` : ""}`}</div>
              </div>
            </div>
          ))
        )}
      </div>

      <button className="btn danger small" onClick={remove} disabled={busy}>Delete this lead card</button>
    </div>
  );
}

export function followUpTitle(f: FollowUpView): string {
  if (f.kind === "nudge") return "Gentle reminder from the bot (free, inside 24 hours)";
  if (f.kind === "template") return `Follow-up ${f.step} of 3 (WhatsApp template ${f.template ?? ""})`;
  return f.note ?? "Task for you";
}

export function statusLabel(s: string): string {
  return ({ sent: "Sent", done: "Done", skipped: "Skipped", cancelled: "Cancelled", failed: "Didn't send", expired: "Window closed", planned: "Planned" } as Record<string, string>)[s] ?? s;
}
