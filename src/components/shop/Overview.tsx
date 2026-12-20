"use client";

import type { FileInfo, MetaSetup, ShopView, UsageRow } from "../types";
import { ConnectWhatsApp } from "./ConnectWhatsApp";

export type Tab = "home" | "bot" | "files" | "try";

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
  return n.startsWith("91") && n.length === 12 ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : `+${n}`;
}

export function Overview(props: {
  shop: ShopView;
  files: FileInfo[];
  usage: UsageRow[];
  totals: { today: number; month: number; customers: number; handoffsMonth: number };
  demo: boolean;
  meta: MetaSetup;
  goTo: (t: Tab) => void;
}) {
  const { shop, files, usage, totals } = props;
  const checklist: { done: boolean; text: string; tab: Tab | null }[] = [
    { done: shop.masterPrompt.trim().length > 40, text: "Write your shop's information for the bot", tab: "bot" },
    { done: Boolean(shop.ownerPhone), text: "Add your own WhatsApp number for alerts", tab: "bot" },
    { done: files.length > 0, text: "Add brochures or sample photos (optional)", tab: "files" },
    { done: shop.connected, text: "Connect your WhatsApp Business number", tab: null },
  ];
  const left = checklist.filter((c) => !c.done);

  return (
    <div>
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

      {shop.approved && <ConnectWhatsApp shop={shop} demo={props.demo} meta={props.meta} />}

      <div className="stats">
        <div className="stat"><div className="num">{totals.today}</div><div className="lbl">Bot replies today</div></div>
        <div className="stat"><div className="num">{totals.month}</div><div className="lbl">Replies this month</div></div>
        <div className="stat"><div className="num">{totals.customers}</div><div className="lbl">Customers</div></div>
        <div className="stat"><div className="num">{totals.handoffsMonth}</div><div className="lbl">Passed to you this month</div></div>
      </div>

      <div className="card">
        <h2>Customer chats</h2>
        <p className="small muted">Numbers and counts only. Chats aren&apos;t saved here, and the bot forgets a chat after one day.</p>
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
