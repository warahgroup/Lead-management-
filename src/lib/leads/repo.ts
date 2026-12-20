import { getDb } from "../db";
import { decryptOrNull, encrypt } from "../crypto";
import type { Lang } from "../bot/language";
import type { Channel } from "../repo";
import type { DateStatus } from "./dates";
import { emptyLead, type AskField, type LeadDetails, type LeadSignals, type LeadState, type Reason } from "./qualify";

export type Stage = "new" | "qualified" | "quoted" | "won" | "lost";
export type Temperature = "hot" | "warm" | "cold";

export const LOST_REASONS = ["Price", "Date taken", "Went elsewhere", "No reply", "Not interested", "Other"] as const;

export interface Lead {
  id: string;
  shopId: string;
  customerId: string;
  channel: Channel;
  contact: string; // number, or "ig:<id>"
  optedOut: boolean;
  followUpsStopped: boolean;
  state: LeadState;
  reasons: Reason[];
  score: number;
  temperature: Temperature;
  stage: Stage;
  hotAlertAt: Date | null;
  rushAlertAt: Date | null;
  wonAmount: number | null;
  lostReason: string | null;
  lastInboundAt: Date | null;
  lastBotAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
  deleteAfter: Date | null;
}

const DAY = 24 * 3600 * 1000;

interface Row {
  id: string;
  shop_id: string;
  customer_id: string;
  channel: Channel;
  details_enc: string | null;
  event_type: string | null;
  event_date: string | Date | null;
  date_status: DateStatus | "unknown";
  decide_by: string | Date | null;
  score: number;
  temperature: Temperature;
  stage: Stage;
  lang: Lang;
  last_asked: AskField | null;
  asked: Partial<Record<AskField, number>>;
  signals: LeadSignals;
  hot_alert_at: Date | null;
  rush_alert_at: Date | null;
  wants_call: boolean;
  won_amount: string | number | null;
  lost_reason: string | null;
  last_inbound_at: Date | null;
  last_bot_at: Date | null;
  created_at: Date;
  updated_at: Date;
  closed_at: Date | null;
  delete_after: Date | null;
  wa_number: string;
  opted_out: boolean;
  followups_stopped: boolean;
}

const COLS = `l.*, c.wa_number, c.opted_out, c.followups_stopped`;

function isoDate(v: string | Date | null): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function toLead(r: Row): Lead {
  let details: LeadDetails = {};
  let reasons: Reason[] = [];
  const plain = decryptOrNull(r.details_enc);
  if (plain) {
    try {
      const d = JSON.parse(plain) as { details?: LeadDetails; reasons?: Reason[] };
      details = d.details ?? {};
      reasons = Array.isArray(d.reasons) ? d.reasons : [];
    } catch {
      /* unreadable details are dropped */
    }
  }
  const state: LeadState = {
    ...emptyLead(r.lang),
    eventType: r.event_type,
    eventDate: isoDate(r.event_date),
    dateStatus: r.date_status,
    decideBy: isoDate(r.decide_by),
    details,
    lastAsked: r.last_asked,
    asked: r.asked ?? {},
    signals: { ...(r.signals ?? {}), wantsCall: r.wants_call || r.signals?.wantsCall },
    lang: r.lang,
  };
  return {
    id: r.id,
    shopId: r.shop_id,
    customerId: r.customer_id,
    channel: r.channel,
    contact: r.wa_number,
    optedOut: r.opted_out,
    followUpsStopped: r.followups_stopped,
    state,
    reasons,
    score: r.score,
    temperature: r.temperature,
    stage: r.stage,
    hotAlertAt: r.hot_alert_at,
    rushAlertAt: r.rush_alert_at,
    wonAmount: r.won_amount === null ? null : Number(r.won_amount),
    lostReason: r.lost_reason,
    lastInboundAt: r.last_inbound_at,
    lastBotAt: r.last_bot_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    closedAt: r.closed_at,
    deleteAfter: r.delete_after,
  };
}

/** When a lead card is deleted: 90 days after lost or cold, 180 days after the last activity otherwise; won leads stay. */
export function keepUntil(stage: Stage, temperature: Temperature, lastActivity: Date): Date | null {
  if (stage === "won") return null;
  if (stage === "lost" || temperature === "cold") return new Date(lastActivity.getTime() + 90 * DAY);
  return new Date(lastActivity.getTime() + 180 * DAY);
}

/** The newest lead that isn't closed, for this customer. */
export async function findOpenLead(customerId: string): Promise<Lead | null> {
  const db = await getDb();
  const r = await db.query<Row>(
    `select ${COLS} from leads l join customers c on c.id = l.customer_id
     where l.customer_id = $1 and l.stage in ('new', 'qualified', 'quoted')
     order by l.created_at desc limit 1`,
    [customerId],
  );
  return r.rows[0] ? toLead(r.rows[0]) : null;
}

export async function createLead(
  shopId: string,
  customerId: string,
  channel: Channel,
  lang: Lang,
  details: LeadDetails,
  now: Date,
): Promise<Lead> {
  const db = await getDb();
  const r = await db.query<{ id: string }>(
    `insert into leads (shop_id, customer_id, channel, lang, details_enc, last_inbound_at, created_at, updated_at, delete_after)
     values ($1, $2, $3, $4, $5, $6, $6, $6, $7) returning id`,
    [shopId, customerId, channel, lang, encrypt(JSON.stringify({ details, reasons: [] })), now, keepUntil("new", "cold", now)],
  );
  return (await getLead(r.rows[0].id))!;
}

export async function getLead(id: string): Promise<Lead | null> {
  const db = await getDb();
  const r = await db.query<Row>(`select ${COLS} from leads l join customers c on c.id = l.customer_id where l.id = $1`, [id]);
  return r.rows[0] ? toLead(r.rows[0]) : null;
}

export async function getLeadForShop(shopId: string, id: string): Promise<Lead | null> {
  const db = await getDb();
  const r = await db.query<Row>(
    `select ${COLS} from leads l join customers c on c.id = l.customer_id where l.id = $1 and l.shop_id = $2`,
    [id, shopId],
  );
  return r.rows[0] ? toLead(r.rows[0]) : null;
}

export async function listLeads(shopId: string, limit = 300): Promise<Lead[]> {
  const db = await getDb();
  const r = await db.query<Row>(
    `select ${COLS} from leads l join customers c on c.id = l.customer_id
     where l.shop_id = $1 and c.wa_number <> 'test-chat'
     order by case l.stage when 'won' then 2 when 'lost' then 3 else 1 end,
       case l.temperature when 'hot' then 1 when 'warm' then 2 else 3 end,
       l.updated_at desc
     limit $2`,
    [shopId, limit],
  );
  return r.rows.map(toLead);
}

export interface LeadSave {
  state: LeadState;
  reasons: Reason[];
  score: number;
  temperature: Temperature;
  stage: Stage;
  lastInboundAt?: Date | null;
  lastBotAt?: Date | null;
  hotAlertAt?: Date | null;
  rushAlertAt?: Date | null;
}

export async function saveLead(lead: Lead, s: LeadSave, now: Date): Promise<void> {
  const db = await getDb();
  const lastActivity = s.lastInboundAt ?? lead.lastInboundAt ?? now;
  await db.query(
    `update leads set details_enc = $2, event_type = $3, event_date = $4, date_status = $5, decide_by = $6, score = $7,
       temperature = $8, stage = $9, lang = $10, last_asked = $11, asked = $12, signals = $13, wants_call = $14,
       last_inbound_at = $15, last_bot_at = $16, hot_alert_at = $17, rush_alert_at = $18, updated_at = $19, delete_after = $20
     where id = $1`,
    [
      lead.id,
      encrypt(JSON.stringify({ details: s.state.details, reasons: s.reasons })),
      s.state.eventType,
      s.state.eventDate,
      s.state.dateStatus,
      s.state.decideBy,
      s.score,
      s.temperature,
      s.stage,
      s.state.lang,
      s.state.lastAsked,
      JSON.stringify(s.state.asked),
      JSON.stringify(s.state.signals),
      Boolean(s.state.signals.wantsCall),
      s.lastInboundAt === undefined ? lead.lastInboundAt : s.lastInboundAt,
      s.lastBotAt === undefined ? lead.lastBotAt : s.lastBotAt,
      s.hotAlertAt === undefined ? lead.hotAlertAt : s.hotAlertAt,
      s.rushAlertAt === undefined ? lead.rushAlertAt : s.rushAlertAt,
      now,
      lead.stage === "won" ? null : keepUntil(s.stage, s.temperature, lastActivity),
    ],
  );
}

/** The shopkeeper moves a lead on the board. Won keeps only name, event, date and amount. */
export async function setStage(
  lead: Lead,
  stage: Stage,
  now: Date,
  extra: { wonAmount?: number | null; lostReason?: string | null } = {},
): Promise<void> {
  const db = await getDb();
  const closed = stage === "won" || stage === "lost";
  let detailsEnc: string | null = null;
  if (stage === "won") {
    const d = lead.state.details;
    detailsEnc = encrypt(JSON.stringify({ details: { name: d.name, nameGiven: d.nameGiven, place: d.place, package: d.package }, reasons: [] }));
  }
  await db.query(
    `update leads set stage = $2, closed_at = $3, won_amount = $4, lost_reason = $5, updated_at = $6, delete_after = $7,
       details_enc = coalesce($8, details_enc), last_asked = case when $9 then null else last_asked end
     where id = $1`,
    [
      lead.id,
      stage,
      closed ? now : null,
      stage === "won" ? (extra.wonAmount ?? null) : null,
      stage === "lost" ? (extra.lostReason ?? "Other") : null,
      now,
      stage === "won" ? null : keepUntil(stage, lead.temperature, stage === "lost" ? now : (lead.lastInboundAt ?? now)),
      detailsEnc,
      closed,
    ],
  );
  if (closed) {
    await db.query("update follow_ups set status = 'cancelled', reason = $2 where lead_id = $1 and status = 'planned'", [lead.id, `marked ${stage}`]);
  }
}

/** The shopkeeper corrects card fields by hand. */
export async function editLeadFields(
  lead: Lead,
  patch: { name?: string | null; eventType?: string | null; eventDate?: string | null; place?: string | null; package?: string | null },
  now: Date,
): Promise<void> {
  const db = await getDb();
  const details = { ...lead.state.details };
  if (patch.name !== undefined) details.name = patch.name ?? undefined;
  if (patch.place !== undefined) details.place = patch.place ?? undefined;
  if (patch.package !== undefined) details.package = patch.package ?? undefined;
  await db.query(
    `update leads set details_enc = $2, event_type = coalesce($3, event_type), event_date = case when $5 then $4::date else event_date end,
       date_status = case when $5 and $4::date is not null then 'free' when $5 then 'unknown' else date_status end, updated_at = $6
     where id = $1`,
    [
      lead.id,
      encrypt(JSON.stringify({ details, reasons: lead.reasons })),
      patch.eventType ?? null,
      patch.eventDate ?? null,
      patch.eventDate !== undefined,
      now,
    ],
  );
}

export async function deleteLead(lead: Lead): Promise<void> {
  const db = await getDb();
  await db.query("delete from leads where id = $1", [lead.id]);
}

// ---------- booked dates (the date test reads these) ----------

export async function bookedDates(shopId: string): Promise<{ day: string; note: string }[]> {
  const db = await getDb();
  const r = await db.query<{ day: string | Date; note: string }>("select day, note from booked_dates where shop_id = $1 order by day", [shopId]);
  return r.rows.map((x) => ({ day: isoDate(x.day)!, note: x.note }));
}

export async function bookedSet(shopId: string): Promise<Set<string>> {
  return new Set((await bookedDates(shopId)).map((d) => d.day));
}

export async function addBookedDate(shopId: string, day: string, note: string): Promise<void> {
  const db = await getDb();
  await db.query(
    "insert into booked_dates (shop_id, day, note) values ($1, $2, $3) on conflict (shop_id, day) do update set note = excluded.note",
    [shopId, day, note],
  );
}

export async function removeBookedDate(shopId: string, day: string): Promise<void> {
  const db = await getDb();
  await db.query("delete from booked_dates where shop_id = $1 and day = $2", [shopId, day]);
}

export async function pruneOldBookedDates(today: string): Promise<void> {
  const db = await getDb();
  await db.query("delete from booked_dates where day < ($1::date - 7)", [today]);
}
