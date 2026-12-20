"use client";

import { useState } from "react";
import { api } from "../api";
import type { FollowUpView, LeadSettingsView } from "../types";
import { followUpTitle, statusLabel } from "./LeadsTab";
import { relTime, whenLabel } from "./leadUi";

export function FollowUpsTab(props: {
  followUps: FollowUpView[];
  setFollowUps: (f: FollowUpView[] | ((cur: FollowUpView[]) => FollowUpView[])) => void;
  paused: { until: string; reason: string } | null;
  settings: LeadSettingsView;
  openLead: (id: string) => void;
}) {
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());
  const planned = props.followUps.filter((f) => f.status === "planned");
  const tasks = planned.filter((f) => f.kind === "task").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const dueTasks = tasks.filter((f) => new Date(f.dueAt).getTime() <= now);
  const laterTasks = tasks.filter((f) => new Date(f.dueAt).getTime() > now);
  const bot = planned.filter((f) => f.kind !== "task").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const recent = props.followUps.filter((f) => f.status !== "planned" && f.status !== "cancelled").slice(0, 30);

  async function done(id: string) {
    setError("");
    try {
      await api(`/api/shop/tasks/${id}`, "POST");
      props.setFollowUps((cur) => cur.map((f) => (f.id === id ? { ...f, status: "done" } : f)));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const Name = ({ f }: { f: FollowUpView }) => (
    <a href="#" onClick={(e) => { e.preventDefault(); props.openLead(f.leadId); }}>{f.leadName ?? (f.channel === "instagram" ? "Instagram customer" : "Open lead")}</a>
  );

  return (
    <div>
      {error && <div className="notice error">{error}</div>}
      {props.paused && (
        <div className="notice warn">
          Automatic follow-ups are paused until {whenLabel(props.paused.until)} ({props.paused.reason}). This keeps your number safe. Replies to customers still work.
        </div>
      )}
      {!props.settings.followUps && <div className="notice warn">Automatic follow-ups are off. Turn them on in Lead setup.</div>}

      <div className="card">
        <h2>Your tasks</h2>
        {dueTasks.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>Nothing to do right now.</p>
        ) : (
          dueTasks.map((f) => (
            <div key={f.id} className="task">
              <div style={{ flex: 1 }}>
                <div><b>{f.note ?? "Follow up"}</b></div>
                <div className="when">
                  <Name f={f} />
                  {f.expiresAt ? ` · reply by hand within ${relTime(f.expiresAt, now).replace("in ", "")}` : ""}
                </div>
              </div>
              <button className="btn small" onClick={() => done(f.id)}>Done</button>
            </div>
          ))
        )}
        {laterTasks.length > 0 && (
          <p className="small muted" style={{ marginTop: 10, marginBottom: 0 }}>
            {laterTasks.length} more task{laterTasks.length === 1 ? "" : "s"} later, next {whenLabel(laterTasks[0].dueAt)}.
          </p>
        )}
      </div>

      <div className="card">
        <h2>What the bot will send</h2>
        {bot.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>Nothing planned.</p>
        ) : (
          bot.slice(0, 40).map((f) => (
            <div key={f.id} className="task">
              <div style={{ flex: 1 }}>
                <div>{followUpTitle(f)}</div>
                <div className="when"><Name f={f} /> · {whenLabel(f.dueAt)} ({relTime(f.dueAt, now)})</div>
              </div>
            </div>
          ))
        )}
        <details style={{ marginTop: 12 }}>
          <summary className="small" style={{ cursor: "pointer", fontWeight: 600 }}>The rules that keep your number safe</summary>
          <ul className="small muted" style={{ paddingLeft: 18, marginBottom: 0 }}>
            <li>Only people who messaged you first. Never bought or imported lists.</li>
            <li>At most 3 follow-ups per lead on WhatsApp, never 2 on the same day, then it stops for good.</li>
            <li>Only between 10 AM and 7 PM, and not on days your shop is closed.</li>
            <li>STOP, &quot;not now&quot; or a block ends every follow-up, on WhatsApp and Instagram.</li>
            <li>Hot leads get no automatic messages: you get a task to call them.</li>
            <li>Instagram: the bot never writes after 24 hours. You get a task to reply by hand within 7 days.</li>
            <li>If Meta marks a follow-up message low quality, follow-ups pause on their own.</li>
          </ul>
        </details>
      </div>

      {recent.length > 0 && (
        <div className="card">
          <h2>Last 3 days</h2>
          {recent.map((f) => (
            <div key={f.id} className="task">
              <div style={{ flex: 1 }}>
                <div>{followUpTitle(f)}</div>
                <div className="when"><Name f={f} /> · {statusLabel(f.status)}{f.reason ? `: ${f.reason}` : ""}{f.sentAt ? ` · ${whenLabel(f.sentAt)}` : ""}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
