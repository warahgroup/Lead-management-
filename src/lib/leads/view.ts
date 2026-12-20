import type { FollowUpView, LeadView } from "@/components/types";
import { prettyDate } from "./dates";
import type { FollowUp } from "./followups";
import type { Lead } from "./repo";

// Plain data for the browser. No chat text exists to show.

function prettyPhone(n: string): string {
  return n.startsWith("91") && n.length === 12 ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : `+${n}`;
}

function iso(d: Date | null | undefined): string | null {
  return d ? new Date(d).toISOString() : null;
}

export function toLeadView(l: Lead, now: Date): LeadView {
  const s = l.state;
  const ig = l.channel === "instagram";
  return {
    id: l.id,
    channel: l.channel,
    contactLabel: ig ? "Instagram" : prettyPhone(l.contact),
    phone: ig ? null : `+${l.contact}`,
    name: s.details.name ?? null,
    eventType: s.eventType,
    eventDate: s.eventDate,
    eventDateLabel: s.eventDate ? prettyDate(s.eventDate, now) : null,
    dateStatus: s.dateStatus,
    decideByLabel: s.decideBy ? prettyDate(s.decideBy, now) : null,
    place: s.details.place ?? null,
    package: s.details.package ?? null,
    budget: s.details.budget ?? null,
    score: l.score,
    temperature: l.temperature,
    stage: l.stage,
    reasons: l.reasons.map((r) => ({ points: r.points, text: r.text })),
    summary: s.details.aiSummary || s.details.summary || "",
    lastInboundAt: iso(l.lastInboundAt),
    createdAt: new Date(l.createdAt).toISOString(),
    wonAmount: l.wonAmount,
    lostReason: l.lostReason,
    optedOut: l.optedOut,
    followUpsStopped: l.followUpsStopped,
    replyByHandUntil: ig && l.lastInboundAt ? new Date(new Date(l.lastInboundAt).getTime() + 7 * 24 * 3600 * 1000).toISOString() : null,
    deleteAfter: iso(l.deleteAfter),
  };
}

export function toFollowUpView(f: FollowUp & { lead_name?: string | null }, now: Date): FollowUpView {
  void now;
  return {
    id: f.id,
    leadId: f.lead_id,
    leadName: f.lead_name ?? null,
    channel: f.channel,
    kind: f.kind,
    step: f.step,
    template: f.template_name,
    note: f.note,
    dueAt: new Date(f.due_at).toISOString(),
    expiresAt: iso(f.expires_at),
    status: f.status,
    reason: f.reason,
    sentAt: iso(f.sent_at),
  };
}
