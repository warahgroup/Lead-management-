import { LIMITS } from "../config";
import { getLlm, costUsd, type LlmUsage } from "../llm";
import { getStore } from "../storage";
import { getWhatsApp, type SenderCtx } from "../whatsapp";
import { getInstagram, igContact } from "../instagram";
import type { IgEcho, IgInbound } from "../instagram/webhook";
import { igCtx, rememberIgSend } from "../channels";
import { getDb } from "../db";
import { leadTurn, type LeadTurnInput } from "../leads/engine";
import { findOpenLead, getLead } from "../leads/repo";
import { extractByRules } from "../leads/qualify";
import { planFollowUps } from "../leads/followups";
import { botHonestyLine, humanLine, instagramMediaLine, notInterestedLine } from "../leads/lines";
import { closedSince, isOpen, istDate } from "../hours";
import { notifyShopkeeper } from "../notify";
import {
  addPendingQuestion,
  addUsage,
  getChatState,
  getDay,
  getSettings,
  getShopByPhoneNumberId,
  getShopByIgUserId,
  recordShopEvent,
  stopFollowUps,
  listFiles,
  markProcessed,
  saveChatState,
  setFileMedia,
  setManualPause,
  setOptOut,
  findCustomer,
  shopToken,
  upsertCustomer,
  type Channel,
  type Customer,
  type Memory,
  type Shop,
  type ShopFile,
} from "../repo";
import type { EchoMessage, InboundMessage } from "../whatsapp/webhook";
import { detectLanguage, languageInstruction, line, type Lang } from "./language";
import { isBotQuestion, isNotInterested, isStart, isStop, isYes, wantsHuman } from "./intents";

export type Outcome =
  | "duplicate"
  | "ignored"
  | "opted_out"
  | "opted_in"
  | "paused"
  | "closed_notice"
  | "closed_silent"
  | "limit_notice"
  | "limit_silent"
  | "media_handoff"
  | "handoff"
  | "answered"
  | "samples"
  | "file"
  | "honest"
  | "not_interested"
  | "error";

/** Keeps replies to 2-3 short lines in WhatsApp style. */
export function tidyReply(text: string): string {
  const lines = text
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/^#+\s*/gm, "")
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, LIMITS.maxReplyLines);
  let out = lines.join("\n");
  if (out.length > LIMITS.maxReplyChars) {
    const cut = out.slice(0, LIMITS.maxReplyChars);
    const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "), cut.lastIndexOf("\n"));
    out = lastStop > 80 ? cut.slice(0, lastStop + 1).trim() : cut.trim() + "…";
  }
  return out;
}

export interface Plan {
  texts: string[];
  file?: ShopFile;
  samples?: ShopFile[];
  samplesFollowUp?: string;
  handoff?: string;
  usage?: LlmUsage;
  memory: Memory;
}

/**
 * Decides the bot's answer to one text message. Shared by the live bot and the
 * shopkeeper's test chat. Sends nothing.
 */
export async function planReply(shop: Shop, memory: Memory, text: string, lang: Lang): Promise<Plan> {
  const mem: Memory = { ...memory, turns: [...memory.turns] };
  const samples = await listFiles(shop.id, "sample");
  const brochures = await listFiles(shop.id, "brochure");
  const plan: Plan = { texts: [], memory: mem };

  const takeSamples = () => {
    if (samples.length === 0) {
      plan.handoff = "Asked for sample photos";
      plan.texts.push(line("handoff", lang));
      mem.awaitingMoreSamples = false;
      return;
    }
    if (mem.sampleCursor >= samples.length) {
      plan.texts.push(line("noMoreSamples", lang));
      mem.sampleCursor = 0;
      mem.awaitingMoreSamples = false;
      return;
    }
    const batch = samples.slice(mem.sampleCursor, mem.sampleCursor + LIMITS.samplesPerBatch);
    mem.sampleCursor += batch.length;
    plan.samples = batch;
    if (mem.sampleCursor < samples.length) {
      plan.samplesFollowUp = line("moreSamples", lang);
      mem.awaitingMoreSamples = true;
    } else {
      mem.awaitingMoreSamples = false;
    }
  };

  // "Yes" after "Want to see more?" sends the next 5 without an AI call.
  if (mem.awaitingMoreSamples && isYes(text)) {
    takeSamples();
    pushTurns(mem, text, plan);
    return plan;
  }
  mem.awaitingMoreSamples = false;

  const settings = await getSettings();
  const result = await (await getLlm()).reply({
    model: settings.model,
    shopName: shop.name,
    masterPrompt: shop.master_prompt,
    qa: shop.qa,
    brochures: brochures.map((b) => ({ id: b.id, name: b.file_name, text: (b.text_content ?? "").slice(0, 15000) })),
    sampleCount: samples.length,
    history: mem.turns,
    message: text,
    languageInstruction: languageInstruction(lang),
  });
  plan.usage = result.usage;

  switch (result.action.type) {
    case "handoff":
      plan.handoff = result.action.question || text;
      plan.texts.push(line("handoff", lang));
      break;
    case "send_samples":
      if (result.text) plan.texts.push(tidyReply(result.text));
      takeSamples();
      break;
    case "send_file": {
      const fileId = result.action.fileId;
      const file = brochures.find((b) => b.id === fileId);
      if (file) {
        plan.file = file;
        plan.texts.push(result.text ? tidyReply(result.text) : line("fileIntro", lang));
      } else {
        plan.handoff = "Asked for a brochure";
        plan.texts.push(line("handoff", lang));
      }
      break;
    }
    default: {
      const reply = tidyReply(result.text);
      if (!reply) {
        plan.handoff = text;
        plan.texts.push(line("handoff", lang));
      } else {
        plan.texts.push(reply);
      }
    }
  }
  pushTurns(mem, text, plan);
  return plan;
}

function pushTurns(mem: Memory, customerText: string, plan: Plan) {
  mem.turns.push({ role: "customer", text: customerText.slice(0, 500) });
  const botParts = [...plan.texts];
  if (plan.file) botParts.push(`[sent the file ${plan.file.file_name}]`);
  if (plan.samples) botParts.push(`[sent ${plan.samples.length} sample photos]`);
  if (plan.samplesFollowUp) botParts.push(plan.samplesFollowUp);
  mem.turns.push({ role: "bot", text: botParts.join("\n").slice(0, 600) || "(no reply)" });
  mem.turns = mem.turns.slice(-LIMITS.memoryMessages);
}

const MEDIA_MAX_AGE_MS = 25 * 24 * 3600 * 1000; // Meta keeps uploaded media 30 days

async function mediaIdFor(ctx: SenderCtx, file: ShopFile, now: Date): Promise<string> {
  if (
    file.meta_media_id &&
    file.meta_media_uploaded_at &&
    now.getTime() - new Date(file.meta_media_uploaded_at).getTime() < MEDIA_MAX_AGE_MS
  ) {
    return file.meta_media_id;
  }
  const bytes = await getStore().get(file.storage_path);
  const id = await getWhatsApp().uploadMedia(ctx, bytes, file.mime, file.file_name);
  await setFileMedia(file.id, id);
  return id;
}

async function alertUncovered(shop: Shop, msg: CustomerMessage, question: string, now: Date) {
  await addPendingQuestion(shop.id, question, now);
  const who = msg.channel === "instagram" ? "a customer on Instagram" : `a customer (+${msg.from})`;
  const where = msg.channel === "instagram" ? "Instagram" : "your WhatsApp Business app";
  await notifyShopkeeper(
    shop,
    "handoff",
    `${shop.name}: ${who} asked something the bot couldn't answer: "${question.slice(0, 200)}". Please reply to them in ${where}.`,
    now,
  );
}

/** A customer message from any channel, after the shop is known. */
export interface CustomerMessage {
  channel: Channel;
  from: string; // WhatsApp number, or "ig:<id>"
  kind: "text" | "media" | "other";
  text: string;
  profileName: string | null;
}

/** How replies go back out on the message's channel. */
interface Out {
  text(t: string): Promise<void>;
  file?(f: ShopFile): Promise<void>;
  samples?(files: ShopFile[]): Promise<void>;
}

/** Handles one customer message to a shop's WhatsApp number. */
export async function handleInbound(msg: InboundMessage, now = new Date()): Promise<Outcome> {
  if (!(await markProcessed(msg.wamid))) return "duplicate";
  const shop = await getShopByPhoneNumberId(msg.phoneNumberId);
  if (!shop || shop.status !== "approved" || !shop.bot_enabled) return "ignored";
  const token = shopToken(shop);
  if (!token) return "ignored";
  const ctx: SenderCtx = { phoneNumberId: msg.phoneNumberId, token };
  const wa = getWhatsApp();
  const out: Out = {
    text: (t) => wa.sendText(ctx, msg.from, t),
    file: async (f) => wa.sendDocument(ctx, msg.from, await mediaIdFor(ctx, f, now), f.file_name),
    samples: async (files) => {
      for (const s of files) await wa.sendImage(ctx, msg.from, await mediaIdFor(ctx, s, now));
    },
  };
  return handleCustomerMessage(
    shop,
    { channel: "whatsapp", from: msg.from, kind: msg.kind, text: msg.text, profileName: msg.profileName ?? null },
    out,
    now,
  );
}

/** Handles one customer message to a shop's Instagram account. */
export async function handleInstagramInbound(msg: IgInbound, now = new Date()): Promise<Outcome> {
  if (!(await markProcessed(`ig:${msg.mid}`))) return "duplicate";
  const shop = await getShopByIgUserId(msg.igUserId);
  if (!shop || shop.status !== "approved" || !shop.bot_enabled) return "ignored";
  const ctx = igCtx(shop);
  if (!ctx) return "ignored";
  const ig = getInstagram();
  const out: Out = { text: async (t) => rememberIgSend(await ig.sendText(ctx, msg.from, t)) };
  const profileName = msg.kind === "text" ? await ig.profileName(ctx, msg.from).catch(() => null) : null;
  return handleCustomerMessage(
    shop,
    { channel: "instagram", from: igContact(msg.from), kind: msg.kind, text: msg.text, profileName },
    out,
    now,
  );
}

async function handleCustomerMessage(shop: Shop, msg: CustomerMessage, out: Out, now: Date): Promise<Outcome> {
  const customer = await upsertCustomer(shop.id, msg.from, msg.channel);
  const text = msg.text.slice(0, LIMITS.maxInboundChars).trim();
  const lang: Lang = msg.kind === "text" && text ? detectLanguage(text) : "en";

  try {
    // STOP / START are honoured at once, whatever else is going on.
    if (msg.kind === "text" && isStop(text)) {
      if (!customer.opted_out) {
        await setOptOut(customer.id, true);
        await recordShopEvent(shop.id, "opt_out", now);
        await out.text(line("stop", lang));
      }
      return "opted_out";
    }
    if (msg.kind === "text" && isStart(text) && customer.opted_out) {
      await setOptOut(customer.id, false);
      await out.text(line("start", lang));
      return "opted_in";
    }
    // Opted out: the bot stays quiet until they send START.
    if (customer.opted_out) return "opted_out";

    const state = await getChatState(customer.id, now);

    // The shopkeeper replied by hand recently: stay out of this chat.
    if (state.manualUntil && state.manualUntil > now) {
      await touchLead(shop, customer, now);
      return "paused";
    }

    const day = istDate(now);
    const usage = await getDay(customer.id, day);
    const atLimit = usage.replies >= shop.daily_limit;

    // Outside business hours: one closed line per closed spell.
    if (!isOpen(shop.business_hours, now)) {
      await touchLead(shop, customer, now);
      const since = closedSince(shop.business_hours, now);
      if ((state.closedNoticeAt && state.closedNoticeAt >= since) || atLimit) return "closed_silent";
      await out.text(line("closed", lang));
      state.closedNoticeAt = now;
      await saveChatState(shop.id, customer.id, state, now);
      await addUsage(shop.id, customer.id, day, { replies: 1 });
      return "closed_notice";
    }

    if (atLimit) {
      if (usage.limit_notice_sent) return "limit_silent";
      await out.text(line("limit", lang));
      await addUsage(shop.id, customer.id, day, { limitNotice: true });
      return "limit_notice";
    }

    const leadInput = (over: Partial<LeadTurnInput>): LeadTurnInput => ({
      shop,
      customer,
      channel: msg.channel,
      text,
      lang,
      profileName: msg.profileName,
      handedOff: false,
      wantsCall: false,
      history: state.memory.turns,
      now,
      ...over,
    });

    // Photos, voice notes and other media: the shop replies by hand.
    if (msg.kind !== "text" || !text) {
      await out.text(line("handoff", lang));
      const lt = await leadTurn(leadInput({ text: "", handedOff: true }));
      for (const t of lt.texts) await out.text(t);
      await addUsage(shop.id, customer.id, day, { replies: 1, handoffs: 1 });
      await alertUncovered(shop, msg, msg.kind === "media" ? "(sent a photo, voice note or file)" : "(sent a message the bot can't read)", now);
      return "media_handoff";
    }

    // "Not now": no more follow-ups, on any channel.
    if (isNotInterested(text)) {
      await stopFollowUps(customer.id, "customer said not now");
      await recordShopEvent(shop.id, "not_now", now);
      await out.text(notInterestedLine(lang));
      await touchLead(shop, customer, now);
      await addUsage(shop.id, customer.id, day, { replies: 1 });
      return "not_interested";
    }

    // A sincere "are you a bot?" gets the honest answer. No AI call needed.
    if (isBotQuestion(text)) {
      await out.text(botHonestyLine(shop.name, lang));
      state.memory.turns.push({ role: "customer", text: text.slice(0, 500) }, { role: "bot", text: botHonestyLine(shop.name, lang) });
      state.memory.turns = state.memory.turns.slice(-LIMITS.memoryMessages);
      await saveChatState(shop.id, customer.id, state, now);
      await touchLead(shop, customer, now);
      await addUsage(shop.id, customer.id, day, { replies: 1 });
      return "honest";
    }

    // Wants a person: always possible. Hot lead alert, or a plain alert.
    if (wantsHuman(text)) {
      await out.text(humanLine(lang));
      const lt = await leadTurn(leadInput({ handedOff: true, wantsCall: true }));
      for (const t of lt.texts) await out.text(t);
      if (!lt.hotAlertSent) await alertUncovered(shop, msg, `Wants to talk to you: "${text.slice(0, 150)}"`, now);
      await addUsage(shop.id, customer.id, day, { replies: 1, handoffs: 1, ...usageParts(lt.usage) });
      return "handoff";
    }

    // A short answer to the bot's own lead question ("14 feb", "Kalyana Mahal")
    // is handled by the lead flow, not sent to the AI as a new question.
    if (await answersLeadQuestion(shop, customer, text, now)) {
      const lt = await leadTurn(leadInput({}));
      if (lt.texts.length) {
        for (const t of lt.texts) await out.text(t);
        state.memory.turns.push({ role: "customer", text: text.slice(0, 500) }, { role: "bot", text: lt.texts.join("\n").slice(0, 600) });
        state.memory.turns = state.memory.turns.slice(-LIMITS.memoryMessages);
        await saveChatState(shop.id, customer.id, state, now);
        await addUsage(shop.id, customer.id, day, { replies: 1, ...usageParts(lt.usage) });
        return "answered";
      }
    }

    const plan = await planReply(shop, state.memory, text, lang);

    // Instagram can't carry the shop's files here: ask for WhatsApp instead.
    if (msg.channel === "instagram" && (plan.file || plan.samples)) {
      plan.file = undefined;
      plan.samples = undefined;
      plan.samplesFollowUp = undefined;
      plan.texts = [instagramMediaLine(lang)];
    }

    for (const t of plan.texts) await out.text(t);
    if (plan.file && out.file) await out.file(plan.file);
    if (plan.samples && out.samples) {
      await out.samples(plan.samples);
      if (plan.samplesFollowUp) await out.text(plan.samplesFollowUp);
    }

    const lt = await leadTurn(leadInput({ handedOff: Boolean(plan.handoff) || Boolean(plan.samplesFollowUp), history: state.memory.turns }));
    for (const t of lt.texts) await out.text(t);
    if (lt.texts.length) {
      plan.memory.turns.push({ role: "bot", text: lt.texts.join("\n").slice(0, 600) });
      plan.memory.turns = plan.memory.turns.slice(-LIMITS.memoryMessages);
    }

    state.memory = plan.memory;
    await saveChatState(shop.id, customer.id, state, now);
    await addUsage(shop.id, customer.id, day, {
      replies: 1,
      ...sumUsage(plan.usage, lt.usage),
      handoffs: plan.handoff ? 1 : 0,
    });

    if (plan.handoff) {
      await alertUncovered(shop, msg, plan.handoff, now);
      return "handoff";
    }
    if (plan.file) return "file";
    if (plan.samples) return "samples";
    return "answered";
  } catch (err) {
    console.error("Bot reply failed for shop", shop.id, (err as Error).message);
    return "error";
  }
}

function usageParts(u: LlmUsage | null | undefined): { inputTokens: number; outputTokens: number; costUsd: number } {
  if (!u) return { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  return { inputTokens: u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens, outputTokens: u.outputTokens, costUsd: costUsd(u) };
}

function sumUsage(a: LlmUsage | null | undefined, b: LlmUsage | null | undefined) {
  const x = usageParts(a);
  const y = usageParts(b);
  return { inputTokens: x.inputTokens + y.inputTokens, outputTokens: x.outputTokens + y.outputTokens, costUsd: x.costUsd + y.costUsd };
}

/** True when the message reads as an answer to the lead question the bot just asked. */
async function answersLeadQuestion(shop: Shop, customer: Customer, text: string, now: Date): Promise<boolean> {
  if (!shop.lead_settings.enabled) return false;
  const lead = await findOpenLead(customer.id);
  const asked = lead?.state.lastAsked;
  if (!lead || !asked) return false;
  const ex = extractByRules(text, lead.state, shop.lead_settings, now);
  const filled =
    (asked === "event_type" && ex.eventType) ||
    (asked === "event_date" && ex.eventDate) ||
    (asked === "decide_by" && (ex.decideBy || ex.eventDate)) ||
    (asked === "place" && ex.place) ||
    (asked === "package" && (ex.package || ex.budget)) ||
    (asked === "name" && ex.name);
  if (filled) return true;
  // Short replies with no question in them are answers too (the AI reads them when set).
  return !/[?]/.test(text) && text.split(/\s+/).length <= 4 && !/\b(price|rate|evlo|photo|sample|brochure|address|timing)/i.test(text);
}

/** A message that got no lead questions still counts as the customer being active. */
async function touchLead(shop: Shop, customer: Customer, now: Date): Promise<void> {
  if (!shop.lead_settings.enabled) return;
  const lead = await findOpenLead(customer.id);
  if (!lead) return;
  const db = await getDb();
  await db.query("update leads set last_inbound_at = $2, updated_at = $2 where id = $1", [lead.id, now]);
  const fresh = await getLead(lead.id);
  if (fresh) await planFollowUps(shop, fresh, now);
}

/** The shopkeeper typed a reply by hand in the WhatsApp Business app. */
export async function handleEcho(echo: EchoMessage, now = new Date()): Promise<"paused" | "ignored"> {
  const shop = await getShopByPhoneNumberId(echo.phoneNumberId);
  if (!shop) return "ignored";
  const customer = (await findCustomer(shop.id, echo.to)) ?? (await upsertCustomer(shop.id, echo.to));
  const typedAt = Math.min(now.getTime(), echo.timestamp.getTime());
  const until = new Date(typedAt + LIMITS.manualPauseMinutes * 60 * 1000);
  await setManualPause(shop.id, customer.id, until, now);
  await markAppActivity(shop.id, echo.timestamp);
  return "paused";
}

/** The shopkeeper replied by hand in the Instagram app. Our own sends echo too; those are skipped. */
export async function handleInstagramEcho(echo: IgEcho, now = new Date()): Promise<"paused" | "ignored"> {
  if (echo.byApp) return "ignored";
  // markProcessed is false when this id was one of our own sends (or a repeat).
  if (!(await markProcessed(`igsent:${echo.mid}`))) return "ignored";
  const shop = await getShopByIgUserId(echo.igUserId);
  if (!shop) return "ignored";
  const contact = igContact(echo.to);
  const customer = (await findCustomer(shop.id, contact)) ?? (await upsertCustomer(shop.id, contact, "instagram"));
  const typedAt = Math.min(now.getTime(), echo.timestamp.getTime());
  await setManualPause(shop.id, customer.id, new Date(typedAt + LIMITS.manualPauseMinutes * 60 * 1000), now);
  return "paused";
}

async function markAppActivity(shopId: string, at: Date): Promise<void> {
  const db = await getDb();
  await db.query("update shops set last_app_activity_at = greatest(coalesce(last_app_activity_at, $2), $2) where id = $1", [shopId, at]);
}
