"use client";

import { useState } from "react";
import type { FileInfo, FollowUpView, InstagramView, LeadView, MetaSetup, ShopView, UsageRow } from "../types";
import { ConnectWhatsApp } from "./ConnectWhatsApp";
import { ConnectInstagram } from "./ConnectInstagram";
import { ChannelBadge, leadLine, leadTitle } from "./leadUi";

export type Tab = "home" | "leads" | "followups" | "bot" | "leadsetup" | "files" | "try";

export function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function prettyNumber(n: string) {
  if (n === "test-chat") return "Your test chat";
  if (n.startsWith("ig:")) return "Instagram customer";
  return n.startsWith("91") && n.length === 12 ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : `+${n}`;
}

export function Overview(props: {
  shop: ShopView;
  files: FileInfo[];
  usage: UsageRow[];
  totals: { today: number; month: number; customers: number; handoffsMonth: number };
  demo: boolean;
  meta: MetaSetup;
  leads: LeadView[];
  followUps: FollowUpView[];
  instagram: InstagramView;
  igNotice: string | null;
  goTo: (t: Tab) => void;
  openLead: (id: string) => void;
}) {
  const { shop, files, usage, totals, leads } = props;
  const checklist: { done: boolean; text: string; tab: Tab | null }[] = [
    { done: shop.masterPrompt.trim().length > 40, text: "Write your shop's information for the bot", tab: "bot" },
    { done: Boolean(shop.ownerPhone), text: "Add your own WhatsApp number for alerts", tab: "bot" },
    { done: files.length > 0, text: "Add brochures or sample photos (optional)", tab: "files" },
    { done: shop.connected, text: "Connect your WhatsApp Business number (below)", tab: null },
    { done: props.instagram.connected, text: "Connect Instagram (optional, below)", tab: null },
  ];
  const [now] = useState(() => Date.now());
  const week = now - 7 * 24 * 3600 * 1000;
  const open = leads.filter((l) => l.stage === "new" || l.stage === "qualified" || l.stage === "quoted");
  const hot = open.filter((l) => l.temperature === "hot");
  const newThisWeek = leads.filter((l) => new Date(l.createdAt).getTime() >= week).length;
  const wonThisMonth = leads.filter((l) => l.stage === "won").length;
  const tasksDue = props.followUps.filter((f) => f.kind === "task" && f.status === "planned" && new Date(f.dueAt).getTime() <= now).length;
  const left = checklist.filter((c) => !c.done);

  return (
    <div>
      {props.igNotice && <div className={`notice ${props.igNotice.startsWith("Instagram is connected") ? "ok" : "warn"}`}>{props.igNotice}</div>}

      {hot.length > 0 && (
        <div className="card" style={{ borderColor: "#f0c2bd" }}>
          <h2>Hot leads: call them now</h2>
          {hot.slice(0, 5).map((l) => (
            <div key={l.id} className="lead-row" onClick={() => props.openLead(l.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && props.openLead(l.id)}>
              <div className="score hot">{l.score}</div>
              <div className="lead-main">
                <div className="row" style={{ gap: 6 }}><span className="lead-name">{leadTitle(l)}</span><ChannelBadge channel={l.channel} /></div>
                <div className="lead-meta">{leadLine(l)}</div>
              </div>
              {l.phone && <a className="btn small" href={`tel:${l.phone}`} onClick={(e) => e.stopPropagation()}>Call</a>}
            </div>
          ))}
        </div>
      )}

      <div className="stats">
        <div className="stat"><div className="num">{newThisWeek}</div><div className="lbl">New leads this week</div></div>
        <div className="stat"><div className="num">{hot.length}</div><div className="lbl">Hot leads open</div></div>
        <div className="stat"><div className="num">{tasksDue}</div><div className="lbl"><a href="#" onClick={(e) => { e.preventDefault(); props.goTo("followups"); }}>Tasks for you</a></div></div>
        <div className="stat"><div className="num">{wonThisMonth}</div><div className="lbl">Won</div></div>
      </div>

      {left.length > 0 && (
        <div className="card">
          <h2>Getting started</h2>
          <ol className="steps">
            {checklist.map((c, i) => (
              <li key={i} style={{ color: c.done ? "var(--muted)" : undefined }}>
                {c.done ? "✓ " : ""}
                {c.tab && !c.done ? (
                  <a href="#" onClick={(e) => { e.preventDefault(); props.goTo(c.tab as Tab); }}>{c.text}</a>
                ) : (
                  c.text
                )}
              </li>
            ))}
          </ol>
          <p className="small muted" style={{ marginBottom: 0 }}>Tip: use <b>Try the bot</b> to see how it answers before customers do.</p>
        </div>
      )}

      {shop.approved && (
        <div className="connect-grid" style={{ marginBottom: 16 }}>
          <ConnectWhatsApp shop={shop} demo={props.demo} meta={props.meta} />
          <ConnectInstagram ig={props.instagram} whatsappConnected={shop.connected} demo={props.demo} />
        </div>
      )}

      <h3 style={{ marginTop: 4 }}>Bot usage</h3>
      <div className="stats">
        <div className="stat"><div className="num">{totals.today}</div><div className="lbl">Bot replies today</div></div>
        <div className="stat"><div className="num">{totals.month}</div><div className="lbl">Replies this month</div></div>
        <div className="stat"><div className="num">{totals.customers}</div><div className="lbl">Customers</div></div>
        <div className="stat"><div className="num">{totals.handoffsMonth}</div><div className="lbl">Passed to you this month</div></div>
      </div>

      <div className="card">
        <h2>Customer chats</h2>
        <p className="small muted">Numbers and counts only. Chats aren&apos;t saved here, and the bot forgets a chat after one day. Lead cards keep only the details in the Leads tab.</p>
        {usage.length === 0 ? (
          <p className="muted" style={{ marginBottom: 0 }}>No customer chats yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Today</th>
                  <th className="num">This month</th>
                  <th className="num hide-sm">Tokens</th>
                  <th className="num hide-sm">Passed to you</th>
                  <th>Last message</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((u) => (
                  <tr key={u.number}>
                    <td>
                      {prettyNumber(u.number)} {u.optedOut && <span className="badge off">Stopped</span>}
                    </td>
                    <td className="num">{u.repliesToday}</td>
                    <td className="num">{u.repliesMonth}</td>
                    <td className="num hide-sm">{u.tokensMonth.toLocaleString("en-IN")}</td>
                    <td className="num hide-sm">{u.handoffsMonth}</td>
                    <td>{ago(u.lastSeen)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 12, marginBottom: 0 }}>
          Each customer gets up to {shop.dailyLimit} bot replies a day. When you reply by hand, the bot stays quiet in that chat for 30 minutes.
        </p>
      </div>
    </div>
  );
}
