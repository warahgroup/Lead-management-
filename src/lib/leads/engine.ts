import { istDate } from "../hours";
import { getLlm, type LlmUsage, type ChatTurn } from "../llm";
import { notifyShopkeeper } from "../notify";
import { getSettings, markNoticeSent, recordShopEvent, type Channel, type Customer, type Shop } from "../repo";
import type { Lang } from "../bot/language";
import { prettyDate } from "./dates";
import { noticeLine } from "./lines";
import { extractByRules, qualifyTurn, scoreLead, type Extracted, type LeadState, type Score, type TurnResult } from "./qualify";
import { bookedSet, createLead, findOpenLead, getLead, saveLead, type Stage } from "./repo";
import { planFollowUps } from "./followups";

// Turns each customer message into lead card updates: reads the fields (rules,
// plus the AI when its key is set), runs the date test, scores the lead, asks
// the next question, alerts the shopkeeper about hot and urgent leads, and
// replans follow-ups.

export interface ComputedTurn {
  turn: TurnResult;
  score: Score;
  usage: LlmUsage | null;
  aiSummary: string | null;
}

/** Reads one message into the lead. Sends and saves nothing, so the test chat can use it too. */
export async function computeTurn(
  shop: Shop,
  prev: LeadState,
  text: string,
  now: Date,
  opts: { allowQuestion: boolean; wasHot: boolean; history: ChatTurn[]; wantsCall?: boolean },
): Promise<ComputedTurn> {
  const settings = shop.lead_settings;
  const ex: Extracted = text ? extractByRules(text, prev, settings, now) : {};
  if (opts.wantsCall) ex.wantsCall = true;
  let usage: LlmUsage | null = null;
  let aiSummary: string | null = null;

  const llm = await getLlm();
  if (text && llm.extractLead && text.split(/\s+/).length >= 2) {
    try {
      const ai = await llm.extractLead({
        model: (await getSettings()).leadModel,
        shopName: shop.name,
        today: istDate(now),
        eventTypes: settings.eventTypes,
        packages: settings.packages.map((p) => p.name),
        lastAsked: prev.lastAsked,
        history: opts.history,
        message: text,
      });
      if (ai) {
        usage = ai.usage;
        aiSummary = ai.summary;
        const f = ai.fields;
        // Rules win for dates (they are checked); the AI fills what rules missed.
        ex.eventType ??= f.eventType ?? undefined;
        ex.eventDate ??= f.eventDate ?? undefined;
        ex.decideBy ??= f.decideBy ?? undefined;
        ex.place ??= f.place ?? undefined;
        ex.package ??= f.package ?? undefined;
        ex.budget ??= f.budgetRupees ?? undefined;
        ex.name ??= f.name ?? undefined;
        if (f.wantsCall) ex.wantsCall = true;
      }
    } catch (err) {
      console.error("Lead reading by AI failed; rules only:", (err as Error).message);
    }
  }

  const booked = await bookedSet(shop.id);
  const turn = qualifyTurn(prev, ex, settings, now, booked, { allowQuestion: opts.allowQuestion, wasHot: opts.wasHot });
  if (aiSummary) turn.state.details.aiSummary = aiSummary;
  const score = scoreLead(turn.state, settings, now);
  return { turn, score, usage, aiSummary };
}

export interface LeadTurnInput {
  shop: Shop;
  customer: Customer;
  channel: Channel;
  text: string; // empty for photos or voice notes
  lang: Lang;
  profileName: string | null;
  handedOff: boolean; // the bot passed this message to the shop
  wantsCall: boolean;
  history: ChatTurn[];
  now: Date;
}

export interface LeadTurnOutput {
  texts: string[];
  usage: LlmUsage | null;
  leadId: string | null;
  hotAlertSent: boolean;
}

export async function leadTurn(input: LeadTurnInput): Promise<LeadTurnOutput> {
  const { shop, customer, channel, text, lang, now } = input;
  const settings = shop.lead_settings;
  if (!settings.enabled) return { texts: [], usage: null, leadId: null, hotAlertSent: false };

  let lead = await findOpenLead(customer.id);
  if (!lead) {
    lead = await createLead(shop.id, customer.id, channel, lang, input.profileName ? { name: input.profileName.slice(0, 40) } : {}, now);
    await recordShopEvent(shop.id, "lead_created", now);
  }

  const prev: LeadState = { ...lead.state, lang, signals: { ...lead.state.signals } };
  // Answering the bot's question on the day it was asked.
  if (prev.lastAsked && lead.lastBotAt && istDate(new Date(lead.lastBotAt)) === istDate(now)) prev.signals.repliedSameDay = true;
  // A reply resets the "ignored our follow-ups" count.
  prev.signals.followUpsUnanswered = 0;

  const wasHot = lead.temperature === "hot";
  const { turn, score, usage } = await computeTurn(shop, prev, text, now, {
    allowQuestion: !input.handedOff && Boolean(text),
    wasHot,
    history: input.history,
    wantsCall: input.wantsCall,
  });

  let stage: Stage = lead.stage;
  if (stage === "new" && turn.state.eventType && turn.state.eventDate && turn.state.dateStatus !== "invalid") stage = "qualified";

  let hotAlertAt = lead.hotAlertAt;
  let hotAlertSent = false;
  const name = turn.state.details.name ?? (channel === "instagram" ? "an Instagram customer" : `+${customer.wa_number}`);
  const firstLine = (turn.state.details.summary ?? "").split("\n")[0];
  if (score.temperature === "hot" && !hotAlertAt) {
    const how = channel === "whatsapp" ? `Call +${customer.wa_number} now.` : "Reply to them on Instagram now.";
    const why = turn.state.signals.wantsCall ? "They asked for a call. " : "";
    hotAlertSent = await notifyShopkeeper(shop, "hot_lead", `Hot lead for ${shop.name}: ${name}. ${why}${firstLine} ${how}`, now);
    hotAlertAt = now;
    await recordShopEvent(shop.id, "hot_lead", now);
  }
  let rushAlertAt = lead.rushAlertAt;
  if (turn.rush && !rushAlertAt && turn.state.eventDate) {
    await notifyShopkeeper(
      shop,
      "urgent_date",
      `Urgent date for ${shop.name}: ${name} wants ${prettyDate(turn.state.eventDate, now)}, inside your ${settings.noticeDays}-day notice. Only you can say if it's possible. ${channel === "whatsapp" ? `Their number: +${customer.wa_number}.` : "They wrote on Instagram."}`,
      now,
    );
    rushAlertAt = now;
  }

  const texts = [...turn.texts];
  if (!customer.notice_sent_at) {
    texts.push(noticeLine(shop.name, lang));
    await markNoticeSent(customer.id, now);
  }

  await saveLead(
    lead,
    {
      state: turn.state,
      reasons: score.reasons,
      score: score.score,
      temperature: score.temperature,
      stage,
      lastInboundAt: now,
      lastBotAt: now,
      hotAlertAt,
      rushAlertAt,
    },
    now,
  );
  const fresh = await getLead(lead.id);
  if (fresh) await planFollowUps(shop, fresh, now);
  return { texts, usage, leadId: lead.id, hotAlertSent };
}
