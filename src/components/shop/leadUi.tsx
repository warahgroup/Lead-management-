"use client";

import type { LeadStage, LeadTemperature, LeadView } from "../types";

export const STAGES: { id: LeadStage; label: string }[] = [
  { id: "new", label: "New" },
  { id: "qualified", label: "Qualified" },
  { id: "quoted", label: "Quoted" },
  { id: "won", label: "Won" },
  { id: "lost", label: "Lost" },
];

export const TEMP_LABEL: Record<LeadTemperature, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };

export function stageLabel(s: LeadStage): string {
  return STAGES.find((x) => x.id === s)?.label ?? s;
}

export function leadTitle(l: LeadView): string {
  return l.name || (l.channel === "instagram" ? "Instagram customer" : l.contactLabel);
}

export function leadLine(l: LeadView): string {
  const parts: string[] = [];
  if (l.eventType) parts.push(l.eventType);
  if (l.eventDateLabel) parts.push(l.eventDateLabel);
  if (l.place) parts.push(l.place);
  if (l.package) parts.push(l.package);
  return parts.join(" · ") || "Asked a question, details not known yet";
}

export function ChannelBadge({ channel }: { channel: "whatsapp" | "instagram" }) {
  return channel === "instagram" ? <span className="badge ig">Instagram</span> : <span className="badge wa">WhatsApp</span>;
}

export function TempBadge({ t }: { t: LeadTemperature }) {
  return <span className={`badge ${t}`}>{TEMP_LABEL[t]}</span>;
}

export function inr(n: number): string {
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

/** "in 3 hr", "2 days left", "5 min ago". */
export function relTime(iso: string, now = Date.now()): string {
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const mins = Math.round(abs / 60000);
  const unit = mins < 60 ? `${mins} min` : mins < 48 * 60 ? `${Math.round(mins / 60)} hr` : `${Math.round(mins / 1440)} days`;
  if (mins < 1) return "now";
  return diff > 0 ? `in ${unit}` : `${unit} ago`;
}

export function whenLabel(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
}
