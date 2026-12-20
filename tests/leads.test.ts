import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleInbound, handleInstagramEcho, handleInstagramInbound } from "@/lib/bot/engine";
import { isBotQuestion, isNotInterested, isStop, wantsHuman } from "@/lib/bot/intents";
import { parseDate, testDate, nearestFree } from "@/lib/leads/dates";
import { emptyLead, extractByRules, parseBudget, qualifyTurn, scoreLead, type LeadState } from "@/lib/leads/qualify";
import { defaultLeadSettings, normalizeLeadSettings } from "@/lib/leads/settings";
import { findOpenLead, getLead, setStage, addBookedDate } from "@/lib/leads/repo";
import { istAt, nextSendSlot, runFollowUps } from "@/lib/leads/followups";
import { defaultBusinessHours } from "@/lib/hours";
import { cleanup, handleTemplateEvent } from "@/lib/jobs";
import { findCustomer } from "@/lib/repo";
import { aiKeyInfo, saveAiKey, setLlmForTests } from "@/lib/llm";
import { MockLlm } from "@/lib/llm/mock";
import type { LeadExtractRequest, LeadExtractResult } from "@/lib/llm";
import { setInstagramForTests } from "@/lib/instagram";
import { MockInstagram } from "@/lib/instagram/mock";
import { parseIgWebhook } from "@/lib/instagram/webhook";
import { parseWebhook } from "@/lib/whatsapp/webhook";
import { riskyCategory } from "@/lib/risk";
import { encrypt } from "@/lib/crypto";
import { msg, newCustomer, sentTo, setup, OPEN_TIME, type TestEnv } from "./helpers";

let env: TestEnv;
let ig: MockInstagram;
const OWNER = "919000000001";
const NOW = OPEN_TIME; // Wed 16 Dec 2026, 11:30 AM India time
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
const TODAY = "2026-12-16";

beforeAll(async () => {
  env = await setup();
  ig = new MockInstagram();
  setInstagramForTests(ig);
});

beforeEach(async () => {
  await env.db.query(
    `update shops set lead_settings = '{}', daily_limit = 25, followups_paused_until = null, followups_paused_reason = null,
       business_hours = $2 where id = $1`,
    [env.shopId, JSON.stringify(defaultBusinessHours())],
  );
  await env.db.query("delete from booked_dates");
  // Each test looks only at its own customers' follow-ups.
  await env.db.query("update follow_ups set status = 'cancelled' where status = 'planned'");
  env.wa.outbox = [];
  env.wa.templateErrors = [];
  ig.outbox = [];
  setLlmForTests(new MockLlm());
});

async function followUpsOf(leadId: string) {
  const r = await env.db.query<{ kind: string; status: string; step: number; due_at: Date; reason: string | null; error_code: string | null }>(
    "select kind, status, step, due_at, reason, error_code from follow_ups where lead_id = $1 order by due_at",
    [leadId],
  );
  return r.rows;
}

async function leadOf(number: string) {
  const c = await findCustomer(env.shopId, number);
  return c ? findOpenLead(c.id) : null;
}

// ---------------------------------------------------------------------------

describe("the date test", () => {
  it("reads common ways of writing a date", () => {
    expect(parseDate("14th Feb", TODAY)).toBe("2027-02-14");
    expect(parseDate("on 14 february 2027", TODAY)).toBe("2027-02-14");
    expect(parseDate("Feb 14", TODAY)).toBe("2027-02-14");
    expect(parseDate("14/2", TODAY, { loose: true })).toBe("2027-02-14");
    expect(parseDate("14-02-2027", TODAY)).toBe("2027-02-14");
    expect(parseDate("2027-02-14", TODAY)).toBe("2027-02-14");
    expect(parseDate("20 dec", TODAY)).toBe("2026-12-20");
    expect(parseDate("next sunday", TODAY)).toBe("2026-12-20");
    expect(parseDate("naalai", TODAY, { loose: true })).toBe("2026-12-17");
  });

  it("doesn't mistake counts or plain words for dates", () => {
    expect(parseDate("2-3 days work", TODAY)).toBeNull();
    expect(parseDate("Sunday open?", TODAY)).toBeNull();
    expect(parseDate("wedding decoration price", TODAY)).toBeNull();
    expect(parseDate("31 feb", TODAY)).toBeNull();
  });

  it("marks past, booked, short-notice and free dates", () => {
    const booked = new Set(["2027-02-14"]);
    expect(testDate("2026-12-01", NOW, booked, 3).status).toBe("invalid");
    expect(testDate("2029-01-01", NOW, booked, 3).status).toBe("invalid");
    expect(testDate("2026-12-17", NOW, booked, 3).status).toBe("rush");
    expect(testDate("2027-02-20", NOW, booked, 3).status).toBe("free");
    const t = testDate("2027-02-14", NOW, booked, 3);
    expect(t.status).toBe("booked");
    expect(t.alternatives).toEqual(["2027-02-13", "2027-02-15"]);
    expect(nearestFree("2026-12-17", TODAY, new Set(["2026-12-17"]), 3)).toEqual(["2026-12-19", "2026-12-20"]);
  });
});

describe("qualification rules", () => {
  const settings = defaultLeadSettings();

  it("reads Tanglish enquiries", () => {
    const ex = extractByRules("Hi anna, kalyanam stage decoration rate enna?", emptyLead("tanglish"), settings, NOW);
    expect(ex.eventType).toBe("Wedding");
    expect(ex.askedPrice).toBe(true);
    const place = extractByRules("Sri Kalyana Mahal, Thanjavur", { ...emptyLead(), lastAsked: "place" }, settings, NOW);
    expect(place.place).toBe("Sri Kalyana Mahal");
    expect(parseBudget("budget 50k")).toBe(50000);
    expect(parseBudget("Rs 1,20,000")).toBe(120000);
    expect(parseBudget("2 lakh")).toBe(200000);
  });

  it("scores a full lead Hot and explains why", () => {
    let s: LeadState = { ...emptyLead(), lastAsked: "event_date" };
    const turn = qualifyTurn(s, { eventType: "Wedding", eventDate: "2027-02-10", place: "Kalyana Mahal", package: "Grand", askedPrice: true }, settings, NOW, new Set(), {
      allowQuestion: true,
      wasHot: false,
    });
    s = turn.state;
    const sc = scoreLead(s, settings, NOW);
    expect(sc.temperature).toBe("hot");
    expect(turn.becameHot).toBe(true);
    expect(sc.reasons.map((r) => r.key)).toEqual(expect.arrayContaining(["dateFree", "within60Days", "packageAtMin", "inArea", "askedPrice"]));
    expect(turn.texts[0]).toMatch(/team will call/i);
  });

  it("scores booked dates and outside-area places down", () => {
    const st = normalizeLeadSettings({ serviceArea: ["Thanjavur", "Trichy"] });
    const s = { ...emptyLead(), eventDate: "2027-02-14", dateStatus: "booked" as const, details: { place: "Chennai" } };
    const sc = scoreLead(s, st, NOW);
    expect(sc.score).toBe(0);
    expect(sc.reasons.some((r) => r.key === "outsideArea")).toBe(true);
    expect(sc.temperature).toBe("cold");
  });

  it("asks one question at a time and never the same one twice in a row", () => {
    const t1 = qualifyTurn(emptyLead(), {}, settings, NOW, new Set(), { allowQuestion: true, wasHot: false });
    expect(t1.state.lastAsked).toBe("event_type");
    const t2 = qualifyTurn(t1.state, {}, settings, NOW, new Set(), { allowQuestion: true, wasHot: false });
    expect(t2.state.lastAsked).toBe("event_date");
    const handedOff = qualifyTurn(emptyLead(), {}, settings, NOW, new Set(), { allowQuestion: false, wasHot: false });
    expect(handedOff.texts).toHaveLength(0);
  });

  it("falls back to defaults for broken settings", () => {
    expect(normalizeLeadSettings({ hotScore: 10, warmScore: 50 }).hotScore).toBe(70);
    expect(normalizeLeadSettings("nonsense").enabled).toBe(true);
  });
});

describe("honest, human and stop words", () => {
  it("knows when someone asks if this is a bot", () => {
    for (const t of ["Are you a bot?", "is this a real person", "neenga robot-a?", "human a?"]) expect(isBotQuestion(t)).toBe(true);
    for (const t of ["robot decoration price?", "I want a bot theme cake"]) expect(isBotQuestion(t)).toBe(false);
  });
  it("knows when someone wants a person", () => {
    expect(wantsHuman("Please call me")).toBe(true);
    expect(wantsHuman("owner kitta pesanum")).toBe(true);
    expect(wantsHuman("call decoration price")).toBe(false);
  });
  it("knows not now and stop", () => {
    expect(isNotInterested("Not now")).toBe(true);
    expect(isNotInterested("venda")).toBe(true);
    expect(isNotInterested("not now, maybe photos?")).toBe(false);
    expect(isStop("bus stop near hall?")).toBe(false);
  });
  it("flags high-risk shops", () => {
    expect(riskyCategory("Wine and beer shop")).toEqual(["wine", "beer"]);
    expect(riskyCategory("Flower decoration")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------

describe("leads on WhatsApp", () => {
  it("creates a lead card, asks one question at a time and alerts on a Hot lead", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "Hi anna, wedding stage decoration rate enna?"), at(0))).toBe("answered");
    const first = sentTo(env.wa, c);
    expect(first[0].text).toMatch(/wedding/i); // the answer from the master prompt comes first
    expect(first[1].text).toMatch(/date/i); // then one question
    expect(first[2].text).toMatch(/STOP/); // then the one-time notice
    let lead = await leadOf(c);
    expect(lead?.state.eventType).toBe("Wedding");
    expect(lead?.stage).toBe("new");

    await handleInbound(msg(c, "14 feb"), at(2));
    let sent = sentTo(env.wa, c);
    expect(sent[sent.length - 1].text).toMatch(/free/i);
    expect(sent[sent.length - 1].text).toMatch(/hall|area/i);
    lead = await leadOf(c);
    expect(lead?.state.eventDate).toBe("2027-02-14");
    expect(lead?.stage).toBe("qualified");

    env.wa.outbox = [];
    await handleInbound(msg(c, "Sri Kalyana Mahal"), at(4));
    sent = sentTo(env.wa, c);
    expect(sent.some((m) => /call you/i.test(m.text ?? ""))).toBe(true);
    const owner = sentTo(env.wa, OWNER);
    expect(owner).toHaveLength(1);
    lead = await leadOf(c);
    expect(lead?.temperature).toBe("hot");
    expect(lead?.hotAlertAt).not.toBeNull();

    // Hot: a call task for the shopkeeper, no automatic templates.
    const fus = await followUpsOf(lead!.id);
    expect(fus.filter((f) => f.status === "planned" && f.kind === "template")).toHaveLength(0);
    expect(fus.some((f) => f.kind === "task" && f.status === "planned")).toBe(true);

    expect(JSON.stringify(owner)).toMatch(/Hot lead/);
    // A second message doesn't send the Hot lead alert again.
    env.wa.outbox = [];
    await handleInbound(msg(c, "Grand package"), at(6));
    expect(JSON.stringify(sentTo(env.wa, OWNER))).not.toMatch(/Hot lead/);
  });

  it("offers the nearest free dates when the date is booked", async () => {
    await addBookedDate(env.shopId, "2027-02-14", "Raman wedding");
    const c = newCustomer();
    await handleInbound(msg(c, "Need wedding decoration on 14 feb"), at(0));
    const sent = sentTo(env.wa, c);
    expect(sent.some((m) => /already booked/i.test(m.text ?? "") && /13 Feb/.test(m.text ?? ""))).toBe(true);
    const lead = await leadOf(c);
    expect(lead?.state.dateStatus).toBe("booked");
    expect(lead?.reasons.some((r) => r.key === "dateBooked")).toBe(true);
  });

  it("alerts the shopkeeper about a date inside the notice period", async () => {
    const c = newCustomer();
    await handleInbound(msg(c, "birthday decoration on 17 dec"), at(0));
    expect(sentTo(env.wa, c).some((m) => /owner will check/i.test(m.text ?? ""))).toBe(true);
    expect(sentTo(env.wa, OWNER).some((m) => /urgent/i.test(JSON.stringify(m)))).toBe(true);
  });

  it("answers honestly when asked if it's a bot, and never claims to be human", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "Are you a bot?"), at(0))).toBe("honest");
    expect(sentTo(env.wa, c)[0].text).toMatch(/AI assistant/);
  });

  it("hands over at once when the customer wants a person", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "please call me"), at(0))).toBe("handoff");
    expect(sentTo(env.wa, OWNER)).toHaveLength(1);
    expect((await leadOf(c))?.temperature).toBe("hot");
  });
});

describe("follow-ups inside Meta's rules", () => {
  async function quietLead() {
    const c = newCustomer();
    await handleInbound(msg(c, "wedding decoration price?"), at(0));
    const lead = await leadOf(c);
    return { c, lead: lead! };
  }

  it("plans a nudge inside 24 hours and at most 3 templates, then sends one a day in sending hours", async () => {
    const { c, lead } = await quietLead();
    const fus = await followUpsOf(lead.id);
    expect(fus.filter((f) => f.kind === "nudge")).toHaveLength(1);
    expect(fus.filter((f) => f.kind === "template")).toHaveLength(3);

    // The nudge: 4 hours later, 3:30 PM, inside the window.
    env.wa.outbox = [];
    let r = await runFollowUps(at(4 * 60 + 1));
    expect(r.sent).toBe(1);
    expect(sentTo(env.wa, c)[0].kind).toBe("text");

    // 9 PM the next day is outside sending hours: nothing goes.
    env.wa.outbox = [];
    r = await runFollowUps(new Date("2026-12-17T15:30:00Z"));
    expect(sentTo(env.wa, c)).toHaveLength(0);

    // Day 1, 10:30 AM: template 1.
    r = await runFollowUps(istAt("2026-12-18", 10 * 60 + 30));
    expect(sentTo(env.wa, c).filter((m) => m.kind === "template")).toHaveLength(1);
    // Same day again: no second template.
    await runFollowUps(istAt("2026-12-18", 15 * 60));
    expect(sentTo(env.wa, c).filter((m) => m.kind === "template")).toHaveLength(1);

    // Later days: up to 3 in all, never more.
    for (const d of ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-23", "2026-12-26", "2026-12-30", "2027-01-05"]) {
      await runFollowUps(istAt(d, 11 * 60));
    }
    expect(sentTo(env.wa, c).filter((m) => m.kind === "template")).toHaveLength(3);
    const after = await getLead(lead.id);
    expect(after?.state.signals.followUpsUnanswered).toBe(3);
    expect(after?.reasons.some((x) => x.key === "noReplyAfterFollowUps")).toBe(true);
  });

  it("cancels the plan when the customer replies, and replans from the reply", async () => {
    const { c, lead } = await quietLead();
    await handleInbound(msg(c, "ok"), at(60));
    const fus = await followUpsOf(lead.id);
    expect(fus.filter((f) => f.status === "cancelled").length).toBeGreaterThan(0);
    expect(fus.filter((f) => f.status === "planned" && f.kind === "template")).toHaveLength(3);
  });

  it("stops everything after STOP or not now", async () => {
    const a = await quietLead();
    await handleInbound(msg(a.c, "STOP"), at(10));
    expect((await followUpsOf(a.lead.id)).every((f) => f.status !== "planned")).toBe(true);

    const b = await quietLead();
    expect(await handleInbound(msg(b.c, "not now"), at(10))).toBe("not_interested");
    expect((await followUpsOf(b.lead.id)).filter((f) => f.status === "planned")).toHaveLength(0);

    env.wa.outbox = [];
    await runFollowUps(istAt("2026-12-18", 11 * 60));
    expect(sentTo(env.wa, a.c)).toHaveLength(0);
    expect(sentTo(env.wa, b.c).filter((m) => m.kind === "template")).toHaveLength(0);
  });

  it("tries once more tomorrow when Meta limits marketing messages (131049)", async () => {
    const { lead } = await quietLead();
    await env.db.query("update follow_ups set status = 'cancelled' where lead_id = $1 and kind = 'nudge'", [lead.id]);
    env.wa.templateErrors = [131049, 131049];
    await runFollowUps(istAt("2026-12-17", 11 * 60));
    let f = (await followUpsOf(lead.id)).find((x) => x.kind === "template" && x.step === 1)!;
    expect(f.status).toBe("planned");
    expect(f.error_code).toBe("131049");
    await runFollowUps(istAt("2026-12-18", 11 * 60));
    f = (await followUpsOf(lead.id)).find((x) => x.kind === "template" && x.step === 1)!;
    expect(f.status).toBe("failed");
  });

  it("pauses a shop's follow-ups when Meta marks a template low quality", async () => {
    const { c } = await quietLead();
    await handleTemplateEvent({ wabaId: "demo-waba", name: "lead_followup_1", event: "PAUSED" }, at(30));
    const shop = await env.db.query<{ followups_paused_until: Date | null; template_quality: Record<string, string> }>(
      "select followups_paused_until, template_quality from shops where id = $1",
      [env.shopId],
    );
    expect(shop.rows[0].followups_paused_until).not.toBeNull();
    expect(shop.rows[0].template_quality.lead_followup_1).toBe("PAUSED");
    env.wa.outbox = [];
    await runFollowUps(istAt("2026-12-17", 11 * 60));
    expect(sentTo(env.wa, c).filter((m) => m.kind === "template")).toHaveLength(0);
  });

  it("sends no templates on closed days or to closed leads", async () => {
    const { c, lead } = await quietLead();
    await setStage(lead, "lost", at(5), { lostReason: "Price" });
    await runFollowUps(istAt("2026-12-18", 11 * 60));
    expect(sentTo(env.wa, c).filter((m) => m.kind === "template")).toHaveLength(0);
    const closedThursday = { ...defaultBusinessHours(), thu: { closed: true, open: "09:00", close: "21:00" } };
    const slot = nextSendSlot(istAt("2026-12-16", 20 * 60), closedThursday);
    expect(slot.toISOString()).toBe(istAt("2026-12-18", 10 * 60 + 30).toISOString());
  });
});

describe("leads on Instagram", () => {
  beforeEach(async () => {
    await env.db.query("update shops set ig_user_id = 'ig-shop-1', ig_username = 'murugan_flowers', ig_token_enc = $2 where id = $1", [
      env.shopId,
      encrypt("mock-ig-token"),
    ]);
  });

  const igMsg = (from: string, text: string, kind: "text" | "media" = "text") => ({
    igUserId: "ig-shop-1",
    from,
    mid: `mid.${Math.random()}`,
    timestamp: new Date(),
    kind,
    text,
  });

  it("answers on Instagram and gives the shopkeeper a reply-by-hand task instead of templates", async () => {
    expect(await handleInstagramInbound(igMsg("igs-100", "wedding decoration price?"), at(0))).toBe("answered");
    expect(ig.outbox.filter((m) => m.to === "igs-100").length).toBeGreaterThanOrEqual(2);
    const lead = await leadOf("ig:igs-100");
    expect(lead?.channel).toBe("instagram");
    const fus = await followUpsOf(lead!.id);
    expect(fus.some((f) => f.kind === "template")).toBe(false);
    expect(fus.some((f) => f.kind === "task" && f.status === "planned")).toBe(true);
  });

  it("asks for a WhatsApp number instead of sending photos on Instagram", async () => {
    await env.db.query(
      "insert into shop_files (shop_id, kind, file_name, mime, size_bytes, storage_path) values ($1, 'sample', 'a.jpg', 'image/jpeg', 10, 'x/a.jpg')",
      [env.shopId],
    );
    await handleInstagramInbound(igMsg("igs-101", "send photos"), at(0));
    expect(ig.outbox.find((m) => m.to === "igs-101")?.text).toMatch(/WhatsApp/);
    await env.db.query("delete from shop_files where shop_id = $1", [env.shopId]);
  });

  it("pauses for the shopkeeper's own replies, not for the bot's echoes", async () => {
    await handleInstagramInbound(igMsg("igs-102", "hello, house warming decoration?"), at(0));
    const ours = ig.outbox.find((m) => m.to === "igs-102")!;
    expect(await handleInstagramEcho({ igUserId: "ig-shop-1", to: "igs-102", mid: ours.mid, timestamp: at(0), byApp: false }, at(0))).toBe("ignored");
    expect(await handleInstagramEcho({ igUserId: "ig-shop-1", to: "igs-102", mid: "typed-by-hand", timestamp: at(1), byApp: false }, at(1))).toBe("paused");
    expect(await handleInstagramInbound(igMsg("igs-102", "ok thanks"), at(2))).toBe("paused");
  });
});

describe("AI reading of lead details", () => {
  it("fills what the rules missed when the AI key is set", async () => {
    class FakeAi extends MockLlm {
      async extractLead(req: LeadExtractRequest): Promise<LeadExtractResult> {
        void req;
        return {
          fields: { eventType: "Wedding", eventDate: "2027-03-01", decideBy: null, place: "Thanjavur", package: null, budgetRupees: null, name: "Priya", wantsCall: false },
          summary: "Wedding on 1 March in Thanjavur.",
          usage: { inputTokens: 300, outputTokens: 40, cacheReadTokens: 0, cacheWriteTokens: 0, model: "claude-haiku-5-5" },
        };
      }
    }
    setLlmForTests(new FakeAi());
    const c = newCustomer();
    await handleInbound(msg(c, "maasi first week kalyanam, Priya here"), at(0));
    const lead = await leadOf(c);
    expect(lead?.state.eventDate).toBe("2027-03-01");
    expect(lead?.state.details.name).toBe("Priya");
    expect(lead?.state.details.aiSummary).toMatch(/1 March/);
  });

  it("keeps the pasted key encrypted", async () => {
    await saveAiKey("sk-ant-test-0123456789abcdefghij");
    const info = await aiKeyInfo();
    expect(info.source).toBe("saved");
    expect(info.last4).toBe("ghij");
    const raw = await env.db.query<{ value: unknown }>("select value from settings where key = 'ai'");
    expect(JSON.stringify(raw.rows[0].value)).not.toContain("0123456789abcdef");
    await saveAiKey(null);
    expect((await aiKeyInfo()).source).toBe("none");
  });
});

describe("keeping only what's needed", () => {
  it("deletes lost leads 90 days later and keeps won leads small", async () => {
    const c1 = newCustomer();
    await handleInbound(msg(c1, "wedding decoration on 20 feb at Sri Kalyana Mahal, my name is Priya"), at(0));
    const won = (await leadOf(c1))!;
    await setStage(won, "won", at(5), { wonAmount: 45000 });
    const w = (await getLead(won.id))!;
    expect(w.deleteAfter).toBeNull();
    expect(w.state.details.name).toBe("Priya");
    expect(w.state.details.summary).toBeUndefined();

    const c2 = newCustomer();
    await handleInbound(msg(c2, "birthday decoration price?"), at(0));
    const lost = (await leadOf(c2))!;
    await setStage(lost, "lost", at(5), { lostReason: "Price" });
    await cleanup(new Date(at(5).getTime() + 89 * 24 * 3600 * 1000));
    expect(await getLead(lost.id)).not.toBeNull();
    await cleanup(new Date(at(5).getTime() + 91 * 24 * 3600 * 1000));
    expect(await getLead(lost.id)).toBeNull();
    expect(await getLead(won.id)).not.toBeNull();
  });
});

describe("webhook parsing", () => {
  it("reads the WhatsApp profile name and template quality events", () => {
    const p = parseWebhook({
      entry: [
        {
          id: "waba-1",
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "pn-1" },
                contacts: [{ wa_id: "919876543210", profile: { name: "Priya" } }],
                messages: [{ from: "919876543210", id: "wamid.1", timestamp: "1700000000", type: "text", text: { body: "hi" } }],
              },
            },
            { field: "message_template_quality_update", value: { message_template_name: "lead_followup_1", new_quality_score: "RED" } },
          ],
        },
      ],
    });
    expect(p.messages[0].profileName).toBe("Priya");
    expect(p.templates[0]).toMatchObject({ wabaId: "waba-1", name: "lead_followup_1", quality: "RED" });
  });

  it("reads Instagram messages and echoes", () => {
    const p = parseIgWebhook({
      object: "instagram",
      entry: [
        {
          id: "ig-shop-1",
          messaging: [
            { sender: { id: "igs-1" }, recipient: { id: "ig-shop-1" }, timestamp: 1700000000000, message: { mid: "m1", text: "price?" } },
            { sender: { id: "ig-shop-1" }, recipient: { id: "igs-1" }, timestamp: 1700000000000, message: { mid: "m2", text: "hi", is_echo: true } },
            { sender: { id: "igs-1" }, recipient: { id: "ig-shop-1" }, message: { mid: "m3", attachments: [{ type: "image" }] } },
          ],
        },
      ],
    });
    expect(p.messages.map((m) => m.kind)).toEqual(["text", "media"]);
    expect(p.echoes[0]).toMatchObject({ to: "igs-1", mid: "m2", byApp: false });
  });
});

describe("service area", () => {
  it("keeps the town with the hall name and doesn't punish a hall without a town", () => {
    const st = normalizeLeadSettings({ serviceArea: ["Thanjavur", "Trichy"] });
    const ex = extractByRules("Sri Kalyana Mahal, Thanjavur", { ...emptyLead(), lastAsked: "place" }, st, NOW);
    expect(ex.place).toBe("Sri Kalyana Mahal, Thanjavur");
    const inArea = scoreLead({ ...emptyLead(), details: { place: ex.place } }, st, NOW);
    expect(inArea.reasons.map((r) => r.key)).toContain("inArea");
    const hallOnly = scoreLead({ ...emptyLead(), details: { place: "Sri Kalyana Mahal" } }, st, NOW);
    expect(hallOnly.reasons).toHaveLength(0);
    const chennai = scoreLead({ ...emptyLead(), details: { place: "Chennai" } }, st, NOW);
    expect(chennai.reasons.map((r) => r.key)).toContain("outsideArea");
  });
});
