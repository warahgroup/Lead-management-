import { config } from "../config";
import { getDb } from "../db";
import { istDate, istParts, DAYS, type BusinessHours } from "../hours";
import { getWhatsApp } from "../whatsapp";
import { GraphError } from "../whatsapp/cloud";
import { sendText, waCtx } from "../channels";
import { getShop, recordShopEvent, stopFollowUps, type Shop } from "../repo";
import { addDays, daysBetween, prettyDate } from "./dates";
import { nudgeLine, questionLine } from "./lines";
import { scoreLead } from "./qualify";
import { getLead, saveLead, type Lead } from "./repo";

// Follow-ups that stay inside Meta's rules. Every limit is enforced here in
// code at the moment of sending, not only when planning:
//  - only people who wrote first, never after STOP, "not now" or a block
//  - WhatsApp: at most 3 marketing templates per lead, never 2 on one day,
//    only 10 AM to 7 PM India time on days the shop is open
//  - free text only inside 24 hours of the customer's last message
//  - Instagram: the bot never messages after 24 hours; the shopkeeper gets a
//    task to reply by hand (7-day human agent window)
//  - Hot leads get no automatic templates: the shopkeeper is told to call
//  - paused for the whole shop when Meta marks a template or the number low quality

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
export const MAX_TEMPLATES = 3;
export const SEND_FROM = 10 * 60; // 10:00 IST, minutes
export const SEND_UNTIL = 19 * 60; // 19:00 IST
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export type FollowUpKind = "nudge" | "template" | "task";

export interface FollowUp {
  id: string;
  lead_id: string;
  shop_id: string;
  channel: "whatsapp" | "instagram";
  kind: FollowUpKind;
  step: number;
  template_name: string | null;
  note: string | null;
  due_at: Date;
  expires_at: Date | null;
  status: string;
  attempts: number;
  reason: string | null;
  error_code: string | null;
  sent_at: Date | null;
  created_at: Date;
}

/** A moment at hh:mm India time on an India date. */
export function istAt(date: string, minutes: number): Date {
  return new Date(Date.parse(`${date}T00:00:00Z`) + minutes * 60_000 - IST_OFFSET_MS);
}

function openOn(hours: BusinessHours, date: string): boolean {
  const jsDay = new Date(`${date}T00:00:00Z`).getUTCDay();
  return !hours[DAYS[(jsDay + 6) % 7]].closed;
}

/** The first allowed sending moment at or after `t`: 10 AM-7 PM IST on a day the shop is open. */
export function nextSendSlot(t: Date, hours: BusinessHours): Date {
  const { date, minutes } = istParts(t);
  if (openOn(hours, date) && minutes >= SEND_FROM && minutes < SEND_UNTIL) return t;
  let day = minutes < SEND_FROM ? date : addDays(date, 1);
  for (let i = 0; i < 8 && !openOn(hours, day); i++) day = addDays(day, 1);
  return istAt(day, SEND_FROM + 30);
}

export function inSendWindow(t: Date, hours: BusinessHours): boolean {
  return nextSendSlot(t, hours).getTime() === t.getTime();
}

/** Template names to use. Demo mode has placeholders so the flow can be tried. */
export function templateNames(shop: Shop): string[] {
  const own = shop.lead_settings.templates.filter(Boolean);
  if (own.length) return own.slice(0, MAX_TEMPLATES);
  return config.useMockWhatsapp ? ["lead_followup_1", "lead_followup_2", "lead_followup_3"] : [];
}

async function insertFollowUp(
  lead: Lead,
  f: { kind: FollowUpKind; step: number; due: Date; template?: string; note?: string; expires?: Date | null },
  now: Date,
): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into follow_ups (lead_id, shop_id, channel, kind, step, template_name, note, due_at, expires_at, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [lead.id, lead.shopId, lead.channel, f.kind, f.step, f.template ?? null, f.note ?? null, f.due, f.expires ?? null, now],
  );
}

async function sentTemplateCount(leadId: string): Promise<number> {
  const db = await getDb();
  const r = await db.query<{ n: number }>("select count(*)::int as n from follow_ups where lead_id = $1 and kind = 'template' and status = 'sent'", [leadId]);
  return r.rows[0]?.n ?? 0;
}

async function hasOpenCallTask(leadId: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.query("select 1 from follow_ups where lead_id = $1 and kind = 'task' and step = 0 and status in ('planned', 'done')", [leadId]);
  return r.rows.length > 0;
}

function displayName(lead: Lead): string {
  return lead.state.details.name || (lead.channel === "instagram" ? "this Instagram customer" : `+${lead.contact}`);
}

/**
 * Replans a lead's follow-ups after something happened (a new message, a new
 * score). Called after every customer message. Sends nothing.
 */
export async function planFollowUps(shop: Shop, lead: Lead, now: Date): Promise<void> {
  const db = await getDb();
  // A new message replaces the old plan. Call tasks stay until the shopkeeper ticks them.
  await db.query(
    `update follow_ups set status = 'cancelled', reason = 'replanned'
     where lead_id = $1 and status = 'planned' and not (kind = 'task' and step = 0)`,
    [lead.id],
  );
  const settings = shop.lead_settings;
  if (!settings.enabled || lead.optedOut || lead.followUpsStopped) return;
  if (lead.stage === "won" || lead.stage === "lost") return;
  const last = lead.lastInboundAt ?? now;
  const hours = shop.business_hours;

  if (lead.temperature === "hot") {
    if (!(await hasOpenCallTask(lead.id))) {
      const note =
        lead.channel === "instagram"
          ? `Hot lead: reply to ${displayName(lead)} by hand on Instagram`
          : `Hot lead: call ${displayName(lead)}`;
      await insertFollowUp(lead, { kind: "task", step: 0, due: now, note, expires: lead.channel === "instagram" ? new Date(last.getTime() + 7 * DAY) : null }, now);
    }
    return; // no automatic templates for hot leads
  }
  if (!settings.followUps) return;

  // One gentle nudge inside the free 24-hour window, if the bot is waiting on an answer.
  if (lead.state.lastAsked) {
    const due = nextSendSlot(new Date(last.getTime() + 4 * HOUR), hours);
    if (due.getTime() < last.getTime() + 23 * HOUR) await insertFollowUp(lead, { kind: "nudge", step: 0, due }, now);
  }

  if (lead.channel === "instagram") {
    // After 24 hours only a person may reply on Instagram, within 7 days.
    const due = nextSendSlot(new Date(last.getTime() + DAY), hours);
    await insertFollowUp(lead, {
      kind: "task",
      step: 1,
      due,
      note: `Reply by hand to ${displayName(lead)} on Instagram`,
      expires: new Date(last.getTime() + 7 * DAY - HOUR),
    }, now);
    return;
  }

  const names = templateNames(shop);
  const sent = await sentTemplateCount(lead.id);
  if (sent >= MAX_TEMPLATES) return;
  if (names.length === 0) {
    // No approved templates yet: remind the shopkeeper to follow up by hand.
    await insertFollowUp(lead, { kind: "task", step: 1, due: nextSendSlot(new Date(last.getTime() + DAY), hours), note: `Follow up with ${displayName(lead)}` }, now);
    return;
  }

  const lastDate = istDate(last);
  let days = [1, 3, 7];
  if (lead.state.decideBy && daysBetween(lastDate, lead.state.decideBy) > 10) {
    days = [1, daysBetween(lastDate, lead.state.decideBy) - 3, daysBetween(lastDate, lead.state.decideBy) + 1];
  }
  let prevDue = 0;
  for (let step = sent + 1; step <= MAX_TEMPLATES; step++) {
    let due = nextSendSlot(istAt(addDays(lastDate, days[step - 1]), SEND_FROM + 30), hours);
    if (due.getTime() - prevDue < DAY) due = nextSendSlot(new Date(prevDue + DAY), hours);
    prevDue = due.getTime();
    const name = names[Math.min(step - 1, names.length - 1)];
    await insertFollowUp(lead, { kind: "template", step, due, template: name }, now);
  }
}

async function finish(id: string, status: string, reason: string | null, extra: { sentAt?: Date; errorCode?: string; dueAt?: Date; attempts?: number } = {}) {
  const db = await getDb();
  await db.query(
    `update follow_ups set status = $2, reason = $3, sent_at = coalesce($4, sent_at), error_code = coalesce($5, error_code),
       due_at = coalesce($6, due_at), attempts = coalesce($7, attempts) where id = $1`,
    [id, status, reason, extra.sentAt ?? null, extra.errorCode ?? null, extra.dueAt ?? null, extra.attempts ?? null],
  );
}

async function sentToday(lead: Lead, now: Date): Promise<boolean> {
  const db = await getDb();
  const r = await db.query<{ sent_at: Date }>(
    `select f.sent_at from follow_ups f join leads l on l.id = f.lead_id
     where l.customer_id = $1 and f.status = 'sent' and f.kind in ('template', 'nudge') and f.sent_at > $2`,
    [lead.customerId, new Date(now.getTime() - 2 * DAY)],
  );
  const today = istDate(now);
  return r.rows.some((x) => istDate(new Date(x.sent_at)) === today || now.getTime() - new Date(x.sent_at).getTime() < 20 * HOUR);
}

export interface RunReport {
  sent: number;
  skipped: number;
  rescheduled: number;
  failed: number;
  expired: number;
}

/** Sends what is due. Safe to run often: every check is repeated here. */
export async function runFollowUps(now = new Date()): Promise<RunReport> {
  const db = await getDb();
  const report: RunReport = { sent: 0, skipped: 0, rescheduled: 0, failed: 0, expired: 0 };
  const exp = await db.query("update follow_ups set status = 'expired', reason = 'reply window closed' where status = 'planned' and expires_at is not null and expires_at <= $1 returning id", [now]);
  report.expired = exp.rows.length;

  const due = await db.query<FollowUp>(
    "select * from follow_ups where status = 'planned' and kind in ('nudge', 'template') and due_at <= $1 order by due_at limit 200",
    [now],
  );
  const shops = new Map<string, Shop | null>();
  for (const f of due.rows) {
    if (!shops.has(f.shop_id)) shops.set(f.shop_id, await getShop(f.shop_id));
    const shop = shops.get(f.shop_id);
    const lead = await getLead(f.lead_id);
    const outcome = await tryOne(f, shop ?? null, lead, now);
    report[outcome]++;
  }
  return report;
}

async function tryOne(f: FollowUp, shop: Shop | null, lead: Lead | null, now: Date): Promise<"sent" | "skipped" | "rescheduled" | "failed"> {
  if (!shop || !lead) return finish(f.id, "cancelled", "lead deleted").then(() => "skipped");
  const stop = async (reason: string) => {
    await finish(f.id, "skipped", reason);
    return "skipped" as const;
  };
  if (shop.status !== "approved" || !shop.bot_enabled) return stop("bot is off");
  if (!shop.lead_settings.enabled || !shop.lead_settings.followUps) return stop("follow-ups are off");
  if (lead.optedOut) return stop("customer sent STOP");
  if (lead.followUpsStopped) return stop("customer said not now");
  if (lead.stage === "won" || lead.stage === "lost") return stop(`lead is ${lead.stage}`);
  if (lead.lastInboundAt && new Date(lead.lastInboundAt) > new Date(f.created_at)) return stop("customer replied");
  if (f.kind === "template" && lead.temperature === "hot") return stop("hot lead: shopkeeper calls instead");

  if (shop.followups_paused_until && new Date(shop.followups_paused_until) > now) {
    await finish(f.id, "planned", `paused: ${shop.followups_paused_reason ?? "quality"}`, { dueAt: nextSendSlot(new Date(shop.followups_paused_until), shop.business_hours) });
    return "rescheduled";
  }
  if (!inSendWindow(now, shop.business_hours)) {
    const slot = nextSendSlot(now, shop.business_hours);
    if (f.kind === "nudge" && lead.lastInboundAt && slot.getTime() > new Date(lead.lastInboundAt).getTime() + 23 * HOUR) {
      return stop("24-hour window would close");
    }
    await finish(f.id, "planned", "waiting for sending hours", { dueAt: slot });
    return "rescheduled";
  }

  if (f.kind === "nudge") {
    if (!lead.lastInboundAt || now.getTime() > new Date(lead.lastInboundAt).getTime() + 23 * HOUR) return stop("24-hour window closed");
    if (await sentToday(lead, now)) return stop("already followed up today");
    const settings = shop.lead_settings;
    const q = lead.state.lastAsked
      ? questionLine(lead.state.lastAsked, lead.state.lang, { eventTypes: settings.eventTypes, packages: settings.packages.map((p) => p.name) })
      : null;
    try {
      await sendText(shop, lead.channel, lead.contact, nudgeLine(lead.state.lang, q));
    } catch (err) {
      await finish(f.id, "failed", (err as Error).message.slice(0, 200));
      return "failed";
    }
    await finish(f.id, "sent", null, { sentAt: now });
    await afterSent(shop, lead, now, false);
    return "sent";
  }

  // Template (WhatsApp only)
  if (lead.channel !== "whatsapp") return stop("templates are WhatsApp only");
  if ((await sentTemplateCount(lead.id)) >= MAX_TEMPLATES) return stop("3 follow-ups already sent");
  if (await sentToday(lead, now)) {
    await finish(f.id, "planned", "one follow-up a day", { dueAt: nextSendSlot(new Date(now.getTime() + DAY), shop.business_hours) });
    return "rescheduled";
  }
  const ctx = waCtx(shop);
  if (!ctx || !f.template_name) return stop("WhatsApp not connected");
  const params = [
    (lead.state.details.name ?? "there").slice(0, 60),
    shop.name.slice(0, 60),
    lead.state.eventDate ? prettyDate(lead.state.eventDate, now) : "your function",
  ];
  try {
    await getWhatsApp().sendTemplate(ctx, lead.contact, f.template_name, shop.lead_settings.templateLang, params);
  } catch (err) {
    const code = err instanceof GraphError ? err.code : undefined;
    if (code === 131049) {
      // Meta's own limit on marketing messages to this person: try once more tomorrow.
      if (f.attempts < 1) {
        await finish(f.id, "planned", "Meta limited marketing messages to this person; trying tomorrow", {
          dueAt: nextSendSlot(new Date(now.getTime() + DAY), shop.business_hours),
          attempts: f.attempts + 1,
          errorCode: "131049",
        });
        return "rescheduled";
      }
      await finish(f.id, "failed", "Meta limited marketing messages to this person", { errorCode: "131049" });
      return "failed";
    }
    if (code === 131050) {
      // The person turned off marketing messages from businesses.
      await stopFollowUps(lead.customerId, "customer turned off marketing messages");
      await finish(f.id, "skipped", "customer turned off marketing messages", { errorCode: "131050" });
      return "skipped";
    }
    await finish(f.id, "failed", (err as Error).message.slice(0, 200), { errorCode: code ? String(code) : undefined });
    return "failed";
  }
  await finish(f.id, "sent", null, { sentAt: now });
  await recordShopEvent(shop.id, "template_sent", now);
  await afterSent(shop, lead, now, true);
  return "sent";
}

async function afterSent(shop: Shop, lead: Lead, now: Date, template: boolean): Promise<void> {
  const state = { ...lead.state, signals: { ...lead.state.signals } };
  if (template) state.signals.followUpsUnanswered = (state.signals.followUpsUnanswered ?? 0) + 1;
  const sc = scoreLead(state, shop.lead_settings, now);
  await saveLead(lead, { state, reasons: sc.reasons, score: sc.score, temperature: sc.temperature === "hot" ? lead.temperature : sc.temperature, stage: lead.stage, lastBotAt: now }, now);
}

// ---------- for the dashboards ----------

export async function shopFollowUps(shopId: string, now: Date): Promise<(FollowUp & { lead_name: string | null })[]> {
  const db = await getDb();
  const r = await db.query<FollowUp & { details_enc: string | null; wa_number: string }>(
    `select f.*, l.details_enc, c.wa_number from follow_ups f join leads l on l.id = f.lead_id join customers c on c.id = l.customer_id
     where f.shop_id = $1 and (f.status = 'planned' or (f.status in ('sent', 'done', 'failed', 'skipped', 'expired') and f.created_at > $2))
     order by case f.status when 'planned' then 0 else 1 end, f.due_at
     limit 300`,
    [shopId, new Date(now.getTime() - 3 * DAY)],
  );
  const { decryptOrNull } = await import("../crypto");
  return r.rows.map((row) => {
    let name: string | null = null;
    const plain = decryptOrNull(row.details_enc);
    if (plain) {
      try {
        name = (JSON.parse(plain) as { details?: { name?: string } }).details?.name ?? null;
      } catch {
        name = null;
      }
    }
    const { details_enc: _drop, wa_number: contact, ...rest } = row;
    void _drop;
    if (!name) name = contact.startsWith("ig:") ? "Instagram customer" : contact.startsWith("91") && contact.length === 12 ? `+91 ${contact.slice(2, 7)} ${contact.slice(7)}` : `+${contact}`;
    return { ...rest, lead_name: name };
  });
}

export async function leadFollowUps(leadId: string): Promise<FollowUp[]> {
  const db = await getDb();
  const r = await db.query<FollowUp>("select * from follow_ups where lead_id = $1 order by due_at", [leadId]);
  return r.rows;
}

/** The shopkeeper ticks a task (called, replied). */
export async function completeTask(shopId: string, id: string, now: Date): Promise<boolean> {
  const db = await getDb();
  const r = await db.query("update follow_ups set status = 'done', sent_at = $3 where id = $1 and shop_id = $2 and kind = 'task' and status = 'planned' returning id", [id, shopId, now]);
  return r.rows.length > 0;
}

/** A shop's follow-ups stop for a while (low template or number quality). */
export async function pauseShopFollowUps(shopId: string, until: Date, reason: string): Promise<void> {
  const db = await getDb();
  await db.query("update shops set followups_paused_until = greatest(coalesce(followups_paused_until, $2), $2), followups_paused_reason = $3 where id = $1", [
    shopId,
    until,
    reason.slice(0, 200),
  ]);
}

export async function resumeShopFollowUps(shopId: string): Promise<void> {
  const db = await getDb();
  await db.query("update shops set followups_paused_until = null, followups_paused_reason = null where id = $1", [shopId]);
}

export { getShop };
