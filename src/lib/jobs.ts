import { getDb } from "./db";
import { config } from "./config";
import { getWhatsApp } from "./whatsapp";
import { normalizeNumber, type HealthEvent, type InboundMessage, type TemplateEvent } from "./whatsapp/webhook";
import { getInstagram } from "./instagram";
import { encrypt } from "./crypto";
import { igCtx } from "./channels";
import { pauseShopFollowUps, runFollowUps } from "./leads/followups";
import { pruneOldBookedDates } from "./leads/repo";
import { istDate } from "./hours";
import { notifyAdmin, notifyNumber, notifyShopkeeper } from "./notify";
import { addAdminAlert, deleteExpired, getShopByWabaId, listShops, shopToken, takePendingQuestions, touchBotContact, type Shop } from "./repo";
import { previousMonth, saveStatements } from "./billing";

// ---------- evening summary ----------

export async function eveningSummary(now = new Date()): Promise<number> {
  const db = await getDb();
  const day = istDate(now);
  let sent = 0;
  for (const shop of await listShops()) {
    if (shop.status !== "approved" || !shop.connected_at) continue;
    const r = await db.query<{ customers: number; replies: number }>(
      `select count(*)::int as customers, coalesce(sum(d.replies), 0)::int as replies
       from customer_day d join customers c on c.id = d.customer_id
       where d.shop_id = $1 and d.day = $2 and c.wa_number <> 'test-chat'`,
      [shop.id, day],
    );
    const { customers, replies } = r.rows[0] ?? { customers: 0, replies: 0 };
    const questions = await takePendingQuestions(shop.id, now); // deleted once read
    if (!shop.owner_phone) continue;
    if (customers === 0 && questions.length === 0) continue;
    const list = questions.slice(0, 10).map((q, i) => `${i + 1}. ${q.slice(0, 120)}`);
    const more = questions.length > 10 ? `\n...and ${questions.length - 10} more` : "";
    const text =
      `${shop.name} today: ${customers} customer${customers === 1 ? "" : "s"} chatted, ${replies} bot repl${replies === 1 ? "y" : "ies"}.` +
      (questions.length
        ? `\nQuestions the bot couldn't answer:\n${list.join("\n")}${more}\nYou can add these answers to your master prompt.`
        : "\nThe bot answered every question.");
    if (await notifyShopkeeper(shop, "summary", text, now)) sent++;
  }
  return sent;
}

// ---------- number health ----------

const QUALITY_ORDER: Record<string, number> = { GREEN: 3, YELLOW: 2, RED: 1, UNKNOWN: 0 };
const TIER_ORDER = (t: string | null) => {
  if (!t) return -1;
  if (/UNLIMITED/i.test(t)) return 1e9;
  const m = /TIER_(\d+)(K)?/i.exec(t);
  return m ? Number(m[1]) * (m[2] ? 1000 : 1) : -1;
};

export function isWorse(prev: { quality: string | null; limit: string | null }, next: { quality: string | null; limit: string | null }): boolean {
  const qPrev = prev.quality ? QUALITY_ORDER[prev.quality] ?? 0 : null;
  const qNext = next.quality ? QUALITY_ORDER[next.quality] ?? 0 : null;
  if (qPrev !== null && qNext !== null && qNext < qPrev) return true;
  if (next.quality === "RED") return true;
  const lPrev = TIER_ORDER(prev.limit);
  const lNext = TIER_ORDER(next.limit);
  return lPrev > 0 && lNext > 0 && lNext < lPrev;
}

async function raiseHealthAlert(shop: Shop, message: string) {
  await addAdminAlert(shop.id, "number_health", message);
  await notifyAdmin(`Number health: ${message}`);
}

export async function healthCheck(now = new Date()): Promise<number> {
  const db = await getDb();
  let alerts = 0;
  for (const shop of await listShops()) {
    const token = shopToken(shop);
    if (!shop.phone_number_id || !token) continue;
    try {
      const h = await getWhatsApp().getPhoneHealth({ phoneNumberId: shop.phone_number_id, token });
      if (isWorse({ quality: shop.quality_rating, limit: shop.messaging_limit }, { quality: h.qualityRating, limit: h.messagingLimit })) {
        await raiseHealthAlert(
          shop,
          `${shop.name}: quality ${shop.quality_rating ?? "?"} -> ${h.qualityRating ?? "?"}, limit ${shop.messaging_limit ?? "?"} -> ${h.messagingLimit ?? "?"}`,
        );
        alerts++;
      }
      if (h.qualityRating === "RED") {
        await pauseShopFollowUps(shop.id, new Date(now.getTime() + 7 * 24 * 3600 * 1000), "number quality is RED");
      }
      await db.query("update shops set quality_rating = $2, messaging_limit = $3, health_checked_at = $4 where id = $1", [
        shop.id,
        h.qualityRating,
        h.messagingLimit,
        now,
      ]);
    } catch (err) {
      await addAdminAlert(shop.id, "health_check_failed", `${shop.name}: couldn't read number health (${(err as Error).message.slice(0, 120)})`);
    }
  }
  return alerts;
}

/** Meta pushes quality and limit changes as webhooks too. */
export async function handleHealthEvent(ev: HealthEvent): Promise<void> {
  const want = normalizeNumber(ev.displayPhone);
  const shop = (await listShops()).find((s) => s.display_phone && normalizeNumber(s.display_phone) === want);
  const bad = /FLAGGED|DOWNGRADE|RESTRICT|VIOLATION|BANNED|DISABLED/i.test(ev.event);
  const msg = `${shop?.name ?? ev.displayPhone}: Meta reported ${ev.event}${ev.currentLimit ? ` (limit ${ev.currentLimit})` : ""}`;
  if (shop) await addAdminAlert(shop.id, bad ? "number_health" : "number_update", msg);
  else await addAdminAlert(null, "number_update", msg);
  if (bad) await notifyAdmin(`Number health: ${msg}`);
}

/**
 * Meta's verdict on a shop's follow-up template. Low quality, paused or
 * disabled templates pause that shop's follow-ups (red flag 3) and alert you.
 */
export async function handleTemplateEvent(ev: TemplateEvent, now = new Date()): Promise<void> {
  const shop = await getShopByWabaId(ev.wabaId);
  if (!shop) return;
  const db = await getDb();
  const label = ev.quality ?? ev.event;
  await db.query("update shops set template_quality = template_quality || $2::jsonb where id = $1", [shop.id, JSON.stringify({ [ev.name]: label })]);
  const bad = ev.quality === "RED" || /PAUSED|DISABLED|FLAGGED|REJECTED/i.test(ev.event);
  if (!bad && ev.quality !== "YELLOW") return;
  const msg = `${shop.name}: Meta marked the template "${ev.name}" as ${label}.`;
  if (bad) {
    // Meta pauses a low-quality template 3 hours, then 6, then disables it. Stay off longer.
    const hours = /DISABLED|REJECTED/i.test(ev.event) ? 24 * 7 : 24;
    await pauseShopFollowUps(shop.id, new Date(now.getTime() + hours * 3600 * 1000), `template ${ev.name} ${label}`);
    await addAdminAlert(shop.id, "template_quality", `${msg} Follow-ups are paused for ${hours >= 48 ? "7 days" : "1 day"}.`);
    await notifyAdmin(`Template quality: ${msg} Follow-ups paused.`);
    await notifyShopkeeper(shop, "template_quality", `${msg} We've paused automatic follow-ups for now so your number stays safe.`, now);
  } else {
    await addAdminAlert(shop.id, "template_quality", `${msg} Watch it; follow-ups pause if it goes RED.`);
  }
}

// ---------- coexistence: keep the WhatsApp Business app alive (red flag 10) ----------

/** The number disconnects if the app isn't opened for about 2 weeks. Remind on day 10, once a week. */
export async function appActivityReminders(now = new Date()): Promise<number> {
  const db = await getDb();
  let sent = 0;
  for (const shop of await listShops()) {
    if (shop.status !== "approved" || !shop.connected_at || !shop.owner_phone) continue;
    const lastSeen = shop.last_app_activity_at ?? shop.connected_at;
    const idleDays = (now.getTime() - new Date(lastSeen).getTime()) / (24 * 3600 * 1000);
    const lastReminder = shop.app_reminder_sent_at ? (now.getTime() - new Date(shop.app_reminder_sent_at).getTime()) / (24 * 3600 * 1000) : Infinity;
    if (idleDays < 10 || lastReminder < 7) continue;
    const ok = await notifyShopkeeper(
      shop,
      "app_reminder",
      `${shop.name}: please open your WhatsApp Business app today and send any message. If the app isn't used for about 2 weeks, WhatsApp disconnects the bot from your number.`,
      now,
    );
    await db.query("update shops set app_reminder_sent_at = $2 where id = $1", [shop.id, now]);
    if (idleDays >= 12) await addAdminAlert(shop.id, "app_idle", `${shop.name}: WhatsApp Business app not used for ${Math.floor(idleDays)} days. The number may disconnect soon.`);
    if (ok) sent++;
  }
  return sent;
}

// ---------- Instagram tokens last about 60 days ----------

export async function refreshInstagramTokens(now = new Date()): Promise<number> {
  const db = await getDb();
  let n = 0;
  for (const shop of await listShops()) {
    const ctx = igCtx(shop);
    if (!ctx) continue;
    const since = shop.ig_token_refreshed_at ?? shop.ig_connected_at;
    if (since && now.getTime() - new Date(since).getTime() < 30 * 24 * 3600 * 1000) continue;
    try {
      const token = await getInstagram().refreshToken(ctx.token);
      await db.query("update shops set ig_token_enc = $2, ig_token_refreshed_at = $3 where id = $1", [shop.id, encrypt(token), now]);
      n++;
    } catch (err) {
      await addAdminAlert(shop.id, "instagram_token", `${shop.name}: couldn't refresh the Instagram login (${(err as Error).message.slice(0, 120)}). The shop may need to connect Instagram again.`);
    }
  }
  return n;
}

// ---------- the bot number itself ----------

/** A shopkeeper (or Raghul) wrote to the bot number: opens the free 24-hour window. */
export async function handleBotNumberMessage(msg: InboundMessage, now = new Date()): Promise<void> {
  const from = normalizeNumber(msg.from);
  await touchBotContact(from, msg.timestamp ?? now);
  const shop = (await listShops()).find((s) => s.owner_phone && normalizeNumber(s.owner_phone) === from);
  if (shop) {
    await notifyNumber(from, `Hi! You're connected. Alerts and the evening summary for ${shop.name} will come here.`, now);
  } else if (config.adminWhatsappNumber && normalizeNumber(config.adminWhatsappNumber) === from) {
    await notifyNumber(from, "Hi Raghul! Admin alerts will come here.", now);
  }
}

// ---------- daily housekeeping ----------

export async function cleanup(now = new Date()): Promise<void> {
  await deleteExpired(now);
  await pruneOldBookedDates(istDate(now));
}

/** Follow-ups due now. Runs from its own scheduled job and after webhooks. */
export async function followUps(now = new Date()) {
  return runFollowUps(now);
}

export async function monthlyStatements(now = new Date()): Promise<number> {
  return saveStatements(previousMonth(now));
}
