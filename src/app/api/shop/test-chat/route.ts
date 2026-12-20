import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, rateLimit, readJson, requireShopApi } from "@/lib/http";
import { planReply } from "@/lib/bot/engine";
import { detectLanguage } from "@/lib/bot/language";
import { isStop } from "@/lib/bot/intents";
import { addUsage, upsertCustomer } from "@/lib/repo";
import { costUsd } from "@/lib/llm";
import { istDate } from "@/lib/hours";
import { LIMITS } from "@/lib/config";
import { computeTurn } from "@/lib/leads/engine";
import { emptyLead, looksLikeAnswer, type LeadState } from "@/lib/leads/qualify";
import { isBotQuestion, isNotInterested, wantsHuman } from "@/lib/bot/intents";
import { botHonestyLine, humanLine, notInterestedLine, noticeLine } from "@/lib/leads/lines";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  message: z.string().trim().min(1, "Type a question.").max(LIMITS.maxInboundChars),
  memory: z
    .object({
      turns: z.array(z.object({ role: z.enum(["customer", "bot"]), text: z.string().max(1000) })).max(LIMITS.memoryMessages),
      sampleCursor: z.number().int().min(0).max(1000),
      awaitingMoreSamples: z.boolean(),
    })
    .optional(),
  lead: z
    .object({
      eventType: z.string().max(60).nullable(),
      eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      dateStatus: z.enum(["unknown", "free", "booked", "rush", "invalid"]),
      decideBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
      details: z.object({
        name: z.string().max(60).optional(),
        nameGiven: z.boolean().optional(),
        forWhom: z.string().max(30).optional(),
        place: z.string().max(100).optional(),
        package: z.string().max(60).optional(),
        budget: z.number().optional(),
        summary: z.string().max(600).optional(),
        aiSummary: z.string().max(600).optional(),
      }),
      lastAsked: z.enum(["event_type", "event_date", "place", "package", "name", "decide_by"]).nullable(),
      asked: z.record(z.string(), z.number().int().min(0).max(20)),
      signals: z.object({
        askedPrice: z.boolean().optional(),
        repliedSameDay: z.boolean().optional(),
        followUpsUnanswered: z.number().int().min(0).max(10).optional(),
        dateTries: z.number().int().min(0).max(10).optional(),
        wantsCall: z.boolean().optional(),
      }),
      lang: z.enum(["en", "tanglish", "ta"]),
      wasHot: z.boolean().optional(),
    })
    .optional(),
});

// Practice chat for the shopkeeper: same answers as the live bot, nothing is
// sent on WhatsApp and nothing is stored except token usage.
export async function POST(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    rateLimit(`test-chat:${shop.id}`, 60, 60 * 60 * 1000);
    const body = await readJson(req, schema);
    const lang = detectLanguage(body.message);
    if (isStop(body.message)) {
      return json({ messages: [{ type: "text", text: "(On WhatsApp this customer would be opted out and get a short confirmation.)" }], memory: body.memory });
    }
    const memory = body.memory ?? { turns: [], sampleCursor: 0, awaitingMoreSamples: false };
    const now = new Date();
    const firstMessage = !body.lead;
    const prevLead: LeadState = body.lead ? { ...(body.lead as LeadState), lang } : emptyLead(lang);
    const wasHot = Boolean(body.lead?.wasHot);
    const messages: ({ type: "text"; text: string } | { type: "image"; fileId: string } | { type: "file"; fileId: string; name: string })[] = [];

    // The same fixed answers the live bot gives, with no AI call.
    if (isNotInterested(body.message)) {
      return json({ messages: [{ type: "text", text: notInterestedLine(lang) }, { type: "text", text: "(On WhatsApp this customer gets no more follow-ups.)" }], memory, lead: body.lead });
    }
    if (isBotQuestion(body.message)) {
      return json({ messages: [{ type: "text", text: botHonestyLine(shop.name, lang) }], memory, lead: body.lead });
    }

    let handoff = false;
    let usage = null as Awaited<ReturnType<typeof planReply>>["usage"] | null;
    let nextMemory = memory;
    const human = wantsHuman(body.message);
    const answering = shop.lead_settings.enabled && !human && looksLikeAnswer(body.message, prevLead, shop.lead_settings, now);
    if (answering) {
      // An answer to the bot's own question: the lead flow below replies.
    } else if (human) {
      messages.push({ type: "text", text: humanLine(lang) });
      handoff = true;
    } else {
      const plan = await planReply(shop, memory, body.message, lang);
      usage = plan.usage ?? null;
      for (const t of plan.texts) messages.push({ type: "text", text: t });
      if (plan.file) messages.push({ type: "file", fileId: plan.file.id, name: plan.file.file_name });
      if (plan.samples) for (const s of plan.samples) messages.push({ type: "image", fileId: s.id });
      if (plan.samplesFollowUp) messages.push({ type: "text", text: plan.samplesFollowUp });
      handoff = Boolean(plan.handoff);
      nextMemory = plan.memory;
    }

    // Lead qualification, exactly as on WhatsApp, but nothing is saved.
    let lead: (LeadState & { wasHot: boolean }) | undefined;
    let card: { score: number; temperature: string; reasons: { points: number; text: string }[]; summary: string } | undefined;
    if (shop.lead_settings.enabled) {
      const r = await computeTurn(shop, prevLead, body.message, now, {
        allowQuestion: !handoff,
        wasHot,
        history: memory.turns,
        wantsCall: human,
      });
      for (const t of r.turn.texts) messages.push({ type: "text", text: t });
      if (firstMessage) messages.push({ type: "text", text: noticeLine(shop.name, lang) });
      lead = { ...r.turn.state, wasHot: wasHot || r.score.temperature === "hot" };
      card = {
        score: r.score.score,
        temperature: r.score.temperature,
        reasons: r.score.reasons.map((x) => ({ points: x.points, text: x.text })),
        summary: r.turn.state.details.aiSummary || r.turn.state.details.summary || "",
      };
      if (r.usage) usage = usage ? { ...usage, inputTokens: usage.inputTokens + r.usage.inputTokens, outputTokens: usage.outputTokens + r.usage.outputTokens } : r.usage;
      if (r.turn.becameHot) messages.push({ type: "text", text: "(On WhatsApp you'd get a Hot lead alert now.)" });
      if (r.turn.rush) messages.push({ type: "text", text: "(Short-notice date: you'd get an urgent alert.)" });
    }

    if (answering && messages.every((m) => m.type === "text" && m.text.startsWith("("))) {
      // Nothing the lead flow could use: answer it like any other message.
      const plan = await planReply(shop, memory, body.message, lang);
      messages.unshift(...plan.texts.map((t) => ({ type: "text" as const, text: t })));
      if (!usage) usage = plan.usage ?? null;
      handoff = Boolean(plan.handoff);
      nextMemory = plan.memory;
    }

    if (usage) {
      const test = await upsertCustomer(shop.id, "test-chat");
      await addUsage(shop.id, test.id, istDate(now), {
        replies: 1,
        inputTokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
        outputTokens: usage.outputTokens,
        costUsd: costUsd(usage),
      });
    }
    if (messages.length === 0) throw new HttpError(500, "No reply");

    return json({ messages, memory: nextMemory, handoff, language: lang, lead, card });
  } catch (err) {
    return errorResponse(err);
  }
}
