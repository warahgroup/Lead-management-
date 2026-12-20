"use client";

import { useState } from "react";
import { api } from "../api";
import type { LeadSettingsView } from "../types";

const QUESTION_LABELS: Record<keyof LeadSettingsView["questions"], string> = {
  event_type: "What is it for? (wedding, birthday…)",
  event_date: "Which date? (runs the date test)",
  place: "Which hall or area?",
  package: "Which package or budget?",
  name: "Their name (skipped when WhatsApp gives it)",
};

const POINT_LABELS: Record<string, string> = {
  dateFree: "Event date given and you're free that day",
  within60Days: "Event is within the next 60 days",
  packageAtMin: "Package at or above your minimum",
  inArea: "Place is inside your service area",
  askedPrice: "Asked for price, photos or a visit",
  repliedSameDay: "Replies the same day",
  gaveName: "Gave a name or said who it's for",
  dateBooked: "Date already booked by you",
  outsideArea: "Place is outside your service area",
  noReplyAfterFollowUps: "No reply after 2 follow-ups",
};

function splitList(s: string): string[] {
  return s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
}

export function LeadSetup(props: {
  settings: LeadSettingsView;
  onSaved: (s: LeadSettingsView) => void;
  booked: { day: string; note: string }[];
  setBooked: (d: { day: string; note: string }[]) => void;
  demo: boolean;
}) {
  const [s, setS] = useState(props.settings);
  const [types, setTypes] = useState(props.settings.eventTypes.join(", "));
  const [area, setArea] = useState(props.settings.serviceArea.join(", "));
  const [tpl, setTpl] = useState([0, 1, 2].map((i) => props.settings.templates[i] ?? ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [day, setDay] = useState("");
  const [note, setNote] = useState("");
  const [dateErr, setDateErr] = useState("");

  async function save() {
    setBusy(true);
    setMsg(null);
    const body: LeadSettingsView = {
      ...s,
      eventTypes: splitList(types),
      serviceArea: splitList(area),
      templates: tpl.map((t) => t.trim()).filter(Boolean),
      packages: s.packages.filter((p) => p.name.trim()),
    };
    try {
      const r = await api<{ settings: LeadSettingsView }>("/api/shop/lead-settings", "PUT", body);
      setS(r.settings);
      props.onSaved(r.settings);
      setMsg({ kind: "ok", text: "Saved. New messages use these settings." });
    } catch (err) {
      setMsg({ kind: "error", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function addDate(e: React.FormEvent) {
    e.preventDefault();
    setDateErr("");
    try {
      const r = await api<{ dates: { day: string; note: string }[] }>("/api/shop/booked-dates", "POST", { day, note });
      props.setBooked(r.dates);
      setDay("");
      setNote("");
    } catch (err) {
      setDateErr((err as Error).message);
    }
  }

  async function removeDate(d: string) {
    try {
      const r = await api<{ dates: { day: string; note: string }[] }>("/api/shop/booked-dates", "DELETE", { day: d });
      props.setBooked(r.dates);
    } catch (err) {
      setDateErr((err as Error).message);
    }
  }

  const setPkg = (i: number, change: Partial<{ name: string; price: number | null }>) =>
    setS({ ...s, packages: s.packages.map((p, j) => (j === i ? { ...p, ...change } : p)) });

  return (
    <div>
      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Lead questions</h2>
          <span className="spacer" />
          <label className="toggle">
            <input type="checkbox" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> On
          </label>
        </div>
        <p className="small muted">After answering the customer, the bot asks these, one at a time, in the customer&apos;s language. It skips what it already knows.</p>
        {(Object.keys(QUESTION_LABELS) as (keyof LeadSettingsView["questions"])[]).map((k) => (
          <label key={k} className="toggle" style={{ display: "flex", margin: "8px 0", fontWeight: 500 }}>
            <input type="checkbox" checked={s.questions[k]} onChange={(e) => setS({ ...s, questions: { ...s.questions, [k]: e.target.checked } })} disabled={!s.enabled} />
            {QUESTION_LABELS[k]}
          </label>
        ))}
        <label className="toggle" style={{ display: "flex", margin: "8px 0", fontWeight: 500 }}>
          <input type="checkbox" checked={s.askDecideBy} onChange={(e) => setS({ ...s, askDecideBy: e.target.checked })} disabled={!s.enabled} />
          &quot;When will you decide?&quot; for events more than 30 days away
        </label>

        <label htmlFor="ty">Event types <span className="hint">Separate with commas. The bot offers these and understands Tamil and Tanglish words for them.</span></label>
        <input id="ty" type="text" value={types} onChange={(e) => setTypes(e.target.value)} />

        <label>Packages <span className="hint">Starting price is optional. With prices, a budget like &quot;50k&quot; is matched to a package.</span></label>
        {s.packages.map((p, i) => (
          <div key={i} className="row" style={{ marginBottom: 8, flexWrap: "nowrap" }}>
            <input type="text" aria-label={`Package ${i + 1} name`} value={p.name} maxLength={40} onChange={(e) => setPkg(i, { name: e.target.value })} />
            <input type="number" aria-label={`Package ${i + 1} starting price`} placeholder="From ₹" min={0} value={p.price ?? ""} onChange={(e) => setPkg(i, { price: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))) })} style={{ maxWidth: 140 }} />
            <button className="btn secondary small" aria-label={`Remove package ${i + 1}`} onClick={() => setS({ ...s, packages: s.packages.filter((_, j) => j !== i), minPackage: Math.max(0, Math.min(s.minPackage, s.packages.length - 2)) })} disabled={s.packages.length <= 1}>✕</button>
          </div>
        ))}
        {s.packages.length < 8 && <button className="btn secondary small" onClick={() => setS({ ...s, packages: [...s.packages, { name: "", price: null }] })}>+ Add package</button>}

        <div className="grid2">
          <div>
            <label htmlFor="mp">Good-lead package <span className="hint">This one and above add points.</span></label>
            <select id="mp" value={s.minPackage} onChange={(e) => setS({ ...s, minPackage: Number(e.target.value) })}>
              {s.packages.map((p, i) => <option key={i} value={i}>{p.name || `Package ${i + 1}`} and above</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="nd">Notice needed (days) <span className="hint">Sooner dates go to you as urgent.</span></label>
            <input id="nd" type="number" min={0} max={60} value={s.noticeDays} onChange={(e) => setS({ ...s, noticeDays: Number(e.target.value) })} />
          </div>
        </div>
        <label htmlFor="ar">Service area <span className="hint">Towns or areas, separated by commas. Leave empty to accept any place.</span></label>
        <input id="ar" type="text" value={area} onChange={(e) => setArea(e.target.value)} placeholder="Thanjavur, Kumbakonam, Trichy" />
      </div>

      <div className="card">
        <h2>Booked dates</h2>
        <p className="small muted">The date test checks these. If a customer asks for a booked date, the bot says so kindly and offers the two nearest free dates.</p>
        {dateErr && <div className="notice error">{dateErr}</div>}
        <form className="row" onSubmit={addDate}>
          <input type="date" aria-label="Booked date" value={day} onChange={(e) => setDay(e.target.value)} required style={{ padding: 10, border: "1px solid #cdd4d0", borderRadius: 10, font: "inherit" }} />
          <input type="text" aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} style={{ flex: 1, minWidth: 160 }} />
          <button className="btn" disabled={!day}>Add</button>
        </form>
        {props.booked.length === 0 ? (
          <p className="muted small" style={{ marginBottom: 0, marginTop: 10 }}>No booked dates yet.</p>
        ) : (
          <div style={{ marginTop: 10 }}>
            {props.booked.map((b) => (
              <div key={b.day} className="doc-row">
                <div style={{ flex: 1 }}>
                  <b>{new Date(`${b.day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</b>
                  {b.note && <span className="muted"> · {b.note}</span>}
                </div>
                <button className="btn secondary small" onClick={() => removeDate(b.day)}>Remove</button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Scoring</h2>
        <div className="grid2">
          <div>
            <label htmlFor="hs" style={{ marginTop: 0 }}>Hot at or above</label>
            <input id="hs" type="number" min={1} max={100} value={s.hotScore} onChange={(e) => setS({ ...s, hotScore: Number(e.target.value) })} />
          </div>
          <div>
            <label htmlFor="ws" style={{ marginTop: 0 }}>Warm at or above</label>
            <input id="ws" type="number" min={0} max={99} value={s.warmScore} onChange={(e) => setS({ ...s, warmScore: Number(e.target.value) })} />
          </div>
        </div>
        <p className="small muted">A Hot lead sends you an alert on WhatsApp at once, and the bot tells the customer you&apos;ll call. Below Warm is Cold.</p>
        <details>
          <summary className="small" style={{ cursor: "pointer", fontWeight: 600 }}>Points for each answer</summary>
          {Object.keys(POINT_LABELS).map((k) => (
            <div key={k} className="points-row">
              <span className="small">{POINT_LABELS[k]}</span>
              <input type="number" min={-50} max={50} aria-label={POINT_LABELS[k]} value={s.points[k] ?? 0} onChange={(e) => setS({ ...s, points: { ...s.points, [k]: Number(e.target.value) } })} />
            </div>
          ))}
        </details>
      </div>

      <div className="card">
        <div className="row">
          <h2 style={{ margin: 0 }}>Automatic follow-ups</h2>
          <span className="spacer" />
          <label className="toggle">
            <input type="checkbox" checked={s.followUps} onChange={(e) => setS({ ...s, followUps: e.target.checked })} /> On
          </label>
        </div>
        <p className="small muted">
          When a customer goes quiet: one gentle reminder inside 24 hours, then up to 3 WhatsApp follow-ups (next day, day 3, day 7), then it stops. Only 10 AM to 7 PM.
        </p>
        <label>WhatsApp template names <span className="hint">After 24 hours, WhatsApp only allows messages Meta approved in advance (Marketing templates). Create them in WhatsApp Manager, then type their names here.{props.demo ? " Demo mode uses sample names." : ""}</span></label>
        {tpl.map((t, i) => (
          <input key={i} type="text" aria-label={`Follow-up ${i + 1} template name`} placeholder={`Follow-up ${i + 1}, like lead_followup_${i + 1}`} value={t} onChange={(e) => setTpl(tpl.map((x, j) => (j === i ? e.target.value.toLowerCase() : x)))} style={{ marginBottom: 8 }} />
        ))}
        <label htmlFor="tl">Template language code</label>
        <input id="tl" type="text" value={s.templateLang} onChange={(e) => setS({ ...s, templateLang: e.target.value })} style={{ maxWidth: 120 }} />
        <p className="small muted" style={{ marginBottom: 0 }}>Each template gets 3 values: {"{{1}}"} customer name, {"{{2}}"} your shop name, {"{{3}}"} event date. Add Yes / Call me / Not now buttons when you create them.</p>
      </div>

      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}
      <button className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : "Save lead setup"}</button>
    </div>
  );
}
