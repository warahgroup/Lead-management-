import { getDb } from "./db";
import { decryptOrNull, encrypt } from "./crypto";
import { LIMITS } from "./config";
import type { ChatTurn } from "./llm/types";
import { normalizeHours, type BusinessHours } from "./hours";
import { normalizeLeadSettings, type LeadSettings } from "./leads/settings";

export interface Shop {
  id: string;
  name: string;
  login_id: string;
  must_change_password: boolean;
  session_version: number;
  status: "pending" | "approved";
  bot_enabled: boolean;
  owner_phone: string | null;
  master_prompt: string;
  qa: { q: string; a: string }[];
  daily_limit: number;
  business_hours: BusinessHours;
  waba_id: string | null;
  phone_number_id: string | null;
  display_phone: string | null;
  access_token_enc: string | null;
  connected_at: Date | null;
  quality_rating: string | null;
  messaging_limit: string | null;
  health_checked_at: Date | null;
  created_at: Date;
  approved_at: Date | null;
  category: string;
  lead_settings: LeadSettings;
  followups_paused_until: Date | null;
  followups_paused_reason: string | null;
  template_quality: Record<string, string>;
  last_app_activity_at: Date | null;
  app_reminder_sent_at: Date | null;
  ig_user_id: string | null;
  ig_username: string | null;
  ig_token_enc: string | null;
  ig_token_refreshed_at: Date | null;
  ig_connected_at: Date | null;
}

const SHOP_COLS = `id, name, login_id, must_change_password, session_version, status, bot_enabled, owner_phone,
  master_prompt, qa, daily_limit, business_hours, waba_id, phone_number_id, display_phone, access_token_enc,
  connected_at, quality_rating, messaging_limit, health_checked_at, created_at, approved_at, category, lead_settings,
  followups_paused_until, followups_paused_reason, template_quality, last_app_activity_at, app_reminder_sent_at,
  ig_user_id, ig_username, ig_token_enc, ig_token_refreshed_at, ig_connected_at`;

function toShop(row: Record<string, unknown>): Shop {
  const qa = Array.isArray(row.qa) ? (row.qa as { q: string; a: string }[]) : [];
  const tq = row.template_quality && typeof row.template_quality === "object" ? (row.template_quality as Record<string, string>) : {};
  return {
    ...(row as unknown as Shop),
    qa,
    business_hours: normalizeHours(row.business_hours),
    lead_settings: normalizeLeadSettings(row.lead_settings),
    template_quality: tq,
    category: typeof row.category === "string" ? row.category : "",
  };
}

export async function getShop(id: string): Promise<Shop | null> {
  const db = await getDb();
  const r = await db.query(`select ${SHOP_COLS} from shops where id = $1`, [id]);
  return r.rows[0] ? toShop(r.rows[0]) : null;
}

export async function getShopByPhoneNumberId(phoneNumberId: string): Promise<Shop | null> {
  const db = await getDb();
  const r = await db.query(`select ${SHOP_COLS} from shops where phone_number_id = $1`, [phoneNumberId]);
  return r.rows[0] ? toShop(r.rows[0]) : null;
}

export async function listShops(): Promise<Shop[]> {
  const db = await getDb();
  const r = await db.query(`select ${SHOP_COLS} from shops order by created_at desc`);
  return r.rows.map(toShop);
}

export async function getShopByIgUserId(igUserId: string): Promise<Shop | null> {
  const db = await getDb();
  const r = await db.query(`select ${SHOP_COLS} from shops where ig_user_id = $1`, [igUserId]);
  return r.rows[0] ? toShop(r.rows[0]) : null;
}

export async function getShopByWabaId(wabaId: string): Promise<Shop | null> {
  const db = await getDb();
  const r = await db.query(`select ${SHOP_COLS} from shops where waba_id = $1 limit 1`, [wabaId]);
  return r.rows[0] ? toShop(r.rows[0]) : null;
}

export function shopToken(shop: Shop): string | null {
  return decryptOrNull(shop.access_token_enc);
}

export function shopIgToken(shop: Shop): string | null {
  return decryptOrNull(shop.ig_token_enc);
}

/** Counts for the admin health panel (opt-outs, "not now", templates sent...). */
export async function recordShopEvent(shopId: string, kind: string, at = new Date()): Promise<void> {
  const db = await getDb();
  await db.query("insert into shop_events (shop_id, kind, created_at) values ($1, $2, $3)", [shopId, kind, at]);
}

// ---------- shop files ----------

export interface ShopFile {
  id: string;
  shop_id: string;
  kind: "brochure" | "sample";
  file_name: string;
  mime: string;
  size_bytes: number;
  storage_path: string;
  text_content: string | null;
  position: number;
  meta_media_id: string | null;
  meta_media_uploaded_at: Date | null;
  created_at: Date;
}

export async function listFiles(shopId: string, kind?: "brochure" | "sample"): Promise<ShopFile[]> {
  const db = await getDb();
  const r = kind
    ? await db.query<ShopFile>("select * from shop_files where shop_id = $1 and kind = $2 order by position, created_at", [shopId, kind])
    : await db.query<ShopFile>("select * from shop_files where shop_id = $1 order by kind, position, created_at", [shopId]);
  return r.rows;
}

export async function getFileForShop(shopId: string, fileId: string): Promise<ShopFile | null> {
  const db = await getDb();
  const r = await db.query<ShopFile>("select * from shop_files where id = $1 and shop_id = $2", [fileId, shopId]);
  return r.rows[0] ?? null;
}

export async function setFileMedia(fileId: string, mediaId: string): Promise<void> {
  const db = await getDb();
  await db.query("update shop_files set meta_media_id = $2, meta_media_uploaded_at = now() where id = $1", [fileId, mediaId]);
}

// ---------- customers ----------

export type Channel = "whatsapp" | "instagram";

export interface Customer {
  id: string;
  shop_id: string;
  wa_number: string; // WhatsApp number, or "ig:<id>" for Instagram
  channel: Channel;
  opted_out: boolean;
  notice_sent_at: Date | null;
  followups_stopped: boolean;
}

const CUSTOMER_COLS = "id, shop_id, wa_number, channel, opted_out, notice_sent_at, followups_stopped";

export async function upsertCustomer(shopId: string, waNumber: string, channel: Channel = "whatsapp"): Promise<Customer> {
  const db = await getDb();
  const r = await db.query<Customer>(
    `insert into customers (shop_id, wa_number, channel) values ($1, $2, $3)
     on conflict (shop_id, wa_number) do update set last_seen = now()
     returning ${CUSTOMER_COLS}`,
    [shopId, waNumber, channel],
  );
  return r.rows[0];
}

export async function findCustomer(shopId: string, waNumber: string): Promise<Customer | null> {
  const db = await getDb();
  const r = await db.query<Customer>(`select ${CUSTOMER_COLS} from customers where shop_id = $1 and wa_number = $2`, [shopId, waNumber]);
  return r.rows[0] ?? null;
}

/** The customer and anyone the shopkeeper merged with them (same person, other channel). */
export async function contactGroupIds(customerId: string): Promise<string[]> {
  const db = await getDb();
  const r = await db.query<{ id: string }>(
    `select id from customers where id = $1
     union
     select c.id from customers c join customers me on me.id = $1
     where me.contact_group is not null and c.contact_group = me.contact_group`,
    [customerId],
  );
  return r.rows.map((x) => x.id);
}

/** STOP works on every channel the person is linked to, and ends all follow-ups. */
export async function setOptOut(customerId: string, optedOut: boolean): Promise<void> {
  const db = await getDb();
  const ids = await contactGroupIds(customerId);
  await db.query(
    `update customers set opted_out = $2, opted_out_at = case when $2 then now() else null end,
       followups_stopped = case when $2 then true else followups_stopped end
     where id = any($1::uuid[])`,
    [ids, optedOut],
  );
  if (optedOut) {
    await db.query(
      `update follow_ups set status = 'cancelled', reason = 'opted out'
       where status = 'planned' and lead_id in (select id from leads where customer_id = any($1::uuid[]))`,
      [ids],
    );
  }
}

/** "Not now" or "not interested": no more follow-ups on any channel; the chat still works. */
export async function stopFollowUps(customerId: string, reason: string): Promise<void> {
  const db = await getDb();
  const ids = await contactGroupIds(customerId);
  await db.query("update customers set followups_stopped = true where id = any($1::uuid[])", [ids]);
  await db.query(
    `update follow_ups set status = 'cancelled', reason = $2
     where status = 'planned' and lead_id in (select id from leads where customer_id = any($1::uuid[]))`,
    [ids, reason],
  );
}

export async function markNoticeSent(customerId: string, at: Date): Promise<void> {
  const db = await getDb();
  await db.query("update customers set notice_sent_at = $2 where id = $1", [customerId, at]);
}

// ---------- daily usage ----------

export interface DayRow {
  replies: number;
  limit_notice_sent: boolean;
}

export async function getDay(customerId: string, day: string): Promise<DayRow> {
  const db = await getDb();
  const r = await db.query<DayRow>("select replies, limit_notice_sent from customer_day where customer_id = $1 and day = $2", [
    customerId,
    day,
  ]);
  return r.rows[0] ?? { replies: 0, limit_notice_sent: false };
}

export async function addUsage(
  shopId: string,
  customerId: string,
  day: string,
  u: { replies?: number; inputTokens?: number; outputTokens?: number; costUsd?: number; handoffs?: number; limitNotice?: boolean },
): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into customer_day (customer_id, shop_id, day, replies, input_tokens, output_tokens, cost_usd, handoffs, limit_notice_sent)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (customer_id, day) do update set
       replies = customer_day.replies + excluded.replies,
       input_tokens = customer_day.input_tokens + excluded.input_tokens,
       output_tokens = customer_day.output_tokens + excluded.output_tokens,
       cost_usd = customer_day.cost_usd + excluded.cost_usd,
       handoffs = customer_day.handoffs + excluded.handoffs,
       limit_notice_sent = customer_day.limit_notice_sent or excluded.limit_notice_sent`,
    [
      customerId,
      shopId,
      day,
      u.replies ?? 0,
      u.inputTokens ?? 0,
      u.outputTokens ?? 0,
      u.costUsd ?? 0,
      u.handoffs ?? 0,
      u.limitNotice ?? false,
    ],
  );
}

// ---------- chat state (24-hour memory) ----------

export interface Memory {
  turns: ChatTurn[];
  sampleCursor: number;
  awaitingMoreSamples: boolean;
}

export interface ChatState {
  memory: Memory;
  manualUntil: Date | null;
  closedNoticeAt: Date | null;
}

const EMPTY_MEMORY: Memory = { turns: [], sampleCursor: 0, awaitingMoreSamples: false };

export async function getChatState(customerId: string, now: Date): Promise<ChatState> {
  const db = await getDb();
  const r = await db.query<{ memory_enc: string | null; manual_until: Date | null; closed_notice_at: Date | null; expires_at: Date }>(
    "select memory_enc, manual_until, closed_notice_at, expires_at from chat_state where customer_id = $1",
    [customerId],
  );
  const row = r.rows[0];
  if (!row || new Date(row.expires_at) <= now) {
    return { memory: { ...EMPTY_MEMORY, turns: [] }, manualUntil: null, closedNoticeAt: null };
  }
  let memory: Memory = { ...EMPTY_MEMORY, turns: [] };
  const plain = decryptOrNull(row.memory_enc);
  if (plain) {
    try {
      const m = JSON.parse(plain) as Partial<Memory>;
      memory = {
        turns: Array.isArray(m.turns) ? m.turns.slice(-LIMITS.memoryMessages) : [],
        sampleCursor: Number(m.sampleCursor) || 0,
        awaitingMoreSamples: Boolean(m.awaitingMoreSamples),
      };
    } catch {
      /* corrupt memory is dropped */
    }
  }
  return {
    memory,
    manualUntil: row.manual_until ? new Date(row.manual_until) : null,
    closedNoticeAt: row.closed_notice_at ? new Date(row.closed_notice_at) : null,
  };
}

export async function saveChatState(
  shopId: string,
  customerId: string,
  state: ChatState,
  now: Date,
): Promise<void> {
  const db = await getDb();
  const memory: Memory = { ...state.memory, turns: state.memory.turns.slice(-LIMITS.memoryMessages) };
  const expires = new Date(now.getTime() + LIMITS.memoryHours * 3600 * 1000);
  await db.query(
    `insert into chat_state (customer_id, shop_id, memory_enc, manual_until, closed_notice_at, expires_at)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (customer_id) do update set memory_enc = excluded.memory_enc, manual_until = excluded.manual_until,
       closed_notice_at = excluded.closed_notice_at, expires_at = excluded.expires_at`,
    [customerId, shopId, encrypt(JSON.stringify(memory)), state.manualUntil, state.closedNoticeAt, expires],
  );
}

export async function setManualPause(shopId: string, customerId: string, until: Date, now: Date): Promise<void> {
  const state = await getChatState(customerId, now);
  state.manualUntil = until;
  await saveChatState(shopId, customerId, state, now);
}

// ---------- pending questions (evening summary) ----------

export async function addPendingQuestion(shopId: string, question: string, now: Date): Promise<void> {
  const db = await getDb();
  await db.query("insert into pending_questions (shop_id, question_enc, created_at, expires_at) values ($1, $2, $3, $4)", [
    shopId,
    encrypt(question.slice(0, 300)),
    now,
    new Date(now.getTime() + 24 * 3600 * 1000),
  ]);
}

export async function takePendingQuestions(shopId: string, now: Date): Promise<string[]> {
  const db = await getDb();
  const r = await db.query<{ question_enc: string }>(
    "delete from pending_questions where shop_id = $1 returning question_enc, expires_at, created_at",
    [shopId],
  );
  void now;
  return r.rows.map((x) => decryptOrNull(x.question_enc)).filter((x): x is string => Boolean(x));
}

// ---------- webhook de-duplication ----------

/** Returns true the first time a message id is seen. */
export async function markProcessed(wamid: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.query("insert into processed_messages (wamid) values ($1) on conflict do nothing returning wamid", [wamid]);
  return r.rows.length > 0;
}

// ---------- cleanup ----------

export async function deleteExpired(now: Date): Promise<void> {
  const db = await getDb();
  await db.query("delete from chat_state where expires_at <= $1", [now]);
  await db.query("delete from pending_questions where expires_at <= $1", [now]);
  await db.query("delete from processed_messages where created_at < $1", [new Date(now.getTime() - 2 * 24 * 3600 * 1000)]);
  await db.query("delete from login_attempts where created_at < $1", [new Date(now.getTime() - 7 * 24 * 3600 * 1000)]);
  // Lead cards past their keep-until date (lost or cold for 90 days).
  await db.query("delete from leads where delete_after is not null and delete_after <= $1", [now]);
  await db.query("delete from follow_ups where status <> 'planned' and created_at < $1", [new Date(now.getTime() - 120 * 24 * 3600 * 1000)]);
  await db.query("delete from shop_events where created_at < $1", [new Date(now.getTime() - 120 * 24 * 3600 * 1000)]);
}

// ---------- settings ----------

export interface Settings {
  model: string;
  leadModel: string; // cheaper model that reads lead details from messages
  usdToInr: number;
  hostingMonthlyInr: number;
  templateCostInr: number;
}

export const DEFAULT_SETTINGS = (defaultModel: string): Settings => ({
  model: defaultModel,
  leadModel: "claude-haiku-5-5",
  usdToInr: 85,
  hostingMonthlyInr: 0,
  templateCostInr: 0.1357, // Rs 0.115 + 18% GST, unverified (check Meta's INR rate card)
});

export async function getSettings(): Promise<Settings> {
  const { config } = await import("./config");
  const db = await getDb();
  const r = await db.query<{ value: Partial<Settings> }>("select value from settings where key = 'app'");
  return { ...DEFAULT_SETTINGS(config.defaultModel), ...(r.rows[0]?.value ?? {}) };
}

export async function saveSettings(s: Settings): Promise<void> {
  const db = await getDb();
  await db.query(
    "insert into settings (key, value) values ('app', $1) on conflict (key) do update set value = excluded.value",
    [JSON.stringify(s)],
  );
}

// ---------- alerts ----------

export async function addAdminAlert(shopId: string | null, kind: string, message: string): Promise<void> {
  const db = await getDb();
  await db.query("insert into admin_alerts (shop_id, kind, message) values ($1, $2, $3)", [shopId, kind, message.slice(0, 500)]);
}

export async function recordShopAlert(shopId: string, kind: string, asTemplate: boolean, costInr: number): Promise<void> {
  const db = await getDb();
  await db.query("insert into shop_alerts (shop_id, kind, as_template, cost_inr) values ($1, $2, $3, $4)", [
    shopId,
    kind,
    asTemplate,
    costInr,
  ]);
}

export async function touchBotContact(waNumber: string, at: Date): Promise<void> {
  const db = await getDb();
  await db.query(
    `insert into bot_contacts (wa_number, last_inbound_at) values ($1, $2)
     on conflict (wa_number) do update set last_inbound_at = greatest(bot_contacts.last_inbound_at, excluded.last_inbound_at)`,
    [waNumber, at],
  );
}

export async function botContactLastInbound(waNumber: string): Promise<Date | null> {
  const db = await getDb();
  const r = await db.query<{ last_inbound_at: Date }>("select last_inbound_at from bot_contacts where wa_number = $1", [waNumber]);
  return r.rows[0] ? new Date(r.rows[0].last_inbound_at) : null;
}
