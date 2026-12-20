import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { handleEcho, handleInbound, tidyReply } from "@/lib/bot/engine";
import { DEMO } from "@/lib/db/seed";
import { setup, msg, newCustomer, sentTo, OPEN_TIME, type TestEnv } from "./helpers";

let env: TestEnv;

beforeAll(async () => {
  env = await setup();
});

beforeEach(async () => {
  // These tests cover the answering bot alone; tests/leads.test.ts covers leads.
  await env.db.query(`update shops set lead_settings = '{"enabled": false}' where id = $1`, [env.shopId]);
  await env.db.query("update shops set daily_limit = 25, business_hours = $1 where id = $2", [
    JSON.stringify({
      mon: { closed: false, open: "09:00", close: "21:00" },
      tue: { closed: false, open: "09:00", close: "21:00" },
      wed: { closed: false, open: "09:00", close: "21:00" },
      thu: { closed: false, open: "09:00", close: "21:00" },
      fri: { closed: false, open: "09:00", close: "21:00" },
      sat: { closed: false, open: "09:00", close: "21:00" },
      sun: { closed: false, open: "09:00", close: "14:00" },
    }),
    env.shopId,
  ]);
  env.wa.outbox = [];
});

const at = (min: number) => new Date(OPEN_TIME.getTime() + min * 60_000);

describe("answers", () => {
  it("answers from the master prompt in 2-3 lines", async () => {
    const c = newCustomer();
    const out = await handleInbound(msg(c, "What is the price for car decoration?"), OPEN_TIME);
    expect(out).toBe("answered");
    const sent = sentTo(env.wa, c);
    expect(sent).toHaveLength(1);
    expect(sent[0].kind).toBe("text");
    expect(sent[0].text).toContain("2,500");
    expect(sent[0].text!.split("\n").length).toBeLessThanOrEqual(3);
  });

  it("hands off a question the shop info doesn't cover and alerts the shopkeeper", async () => {
    const c = newCustomer();
    const out = await handleInbound(msg(c, "Xylophone zebra quantum?"), OPEN_TIME);
    expect(out).toBe("handoff");
    expect(sentTo(env.wa, c)[0].text).toMatch(/shop will reply/i);
    const toOwner = sentTo(env.wa, "919000000001");
    expect(toOwner.length).toBe(1);
    const pending = await env.db.query("select * from pending_questions where shop_id = $1", [env.shopId]);
    expect(pending.rows.length).toBeGreaterThan(0);
  });

  it("ignores a repeated webhook delivery", async () => {
    const c = newCustomer();
    const m = msg(c, "car decoration price?");
    expect(await handleInbound(m, OPEN_TIME)).toBe("answered");
    expect(await handleInbound(m, OPEN_TIME)).toBe("duplicate");
    expect(sentTo(env.wa, c)).toHaveLength(1);
  });

  it("sends the shop's reply line for photos and voice notes", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "", "media"), OPEN_TIME)).toBe("media_handoff");
    expect(sentTo(env.wa, c)[0].text).toMatch(/shop will reply/i);
  });

  it("stays quiet when the bot is switched off", async () => {
    await env.db.query("update shops set bot_enabled = false where id = $1", [env.shopId]);
    const c = newCustomer();
    expect(await handleInbound(msg(c, "car decoration price?"), OPEN_TIME)).toBe("ignored");
    expect(sentTo(env.wa, c)).toHaveLength(0);
    await env.db.query("update shops set bot_enabled = true where id = $1", [env.shopId]);
  });
});

describe("daily limit", () => {
  it("sends the limit line once, then stays silent", async () => {
    await env.db.query("update shops set daily_limit = 2 where id = $1", [env.shopId]);
    const c = newCustomer();
    expect(await handleInbound(msg(c, "car decoration price?"), at(0))).toBe("answered");
    expect(await handleInbound(msg(c, "stage decoration price?"), at(1))).toBe("answered");
    expect(await handleInbound(msg(c, "arch price?"), at(2))).toBe("limit_notice");
    expect(await handleInbound(msg(c, "hello?"), at(3))).toBe("limit_silent");
    expect(await handleInbound(msg(c, "hello again?"), at(4))).toBe("limit_silent");
    expect(sentTo(env.wa, c)).toHaveLength(3);
  });

  it("resets at India midnight", async () => {
    await env.db.query("update shops set daily_limit = 1 where id = $1", [env.shopId]);
    const c = newCustomer();
    expect(await handleInbound(msg(c, "car decoration price?"), at(0))).toBe("answered");
    expect(await handleInbound(msg(c, "car decoration price?"), at(1))).toBe("limit_notice");
    // Next day 11:30 AM India time.
    expect(await handleInbound(msg(c, "car decoration price?"), at(24 * 60))).toBe("answered");
  });
});

describe("shopkeeper replies by hand", () => {
  it("pauses the bot for 30 minutes in that chat only", async () => {
    const c = newCustomer();
    const other = newCustomer();
    await handleEcho({ phoneNumberId: DEMO.shopPhoneNumberId, to: c, timestamp: at(0) }, at(0));
    expect(await handleInbound(msg(c, "car decoration price?"), at(10))).toBe("paused");
    expect(await handleInbound(msg(c, "car decoration price?"), at(29))).toBe("paused");
    expect(await handleInbound(msg(other, "car decoration price?"), at(10))).toBe("answered");
    expect(await handleInbound(msg(c, "car decoration price?"), at(31))).toBe("answered");
  });

  it("a later hand reply extends the pause", async () => {
    const c = newCustomer();
    await handleEcho({ phoneNumberId: DEMO.shopPhoneNumberId, to: c, timestamp: at(0) }, at(0));
    await handleEcho({ phoneNumberId: DEMO.shopPhoneNumberId, to: c, timestamp: at(20) }, at(20));
    expect(await handleInbound(msg(c, "car decoration price?"), at(40))).toBe("paused");
    expect(await handleInbound(msg(c, "car decoration price?"), at(51))).toBe("answered");
  });
});

describe("business hours", () => {
  it("sends the closed line once per closed spell", async () => {
    const c = newCustomer();
    // Wednesday 10 PM India time (16:30 UTC): closed.
    const night = new Date("2026-12-16T16:30:00Z");
    expect(await handleInbound(msg(c, "car decoration price?"), night)).toBe("closed_notice");
    expect(await handleInbound(msg(c, "hello?"), new Date(night.getTime() + 60 * 60_000))).toBe("closed_silent");
    expect(sentTo(env.wa, c)).toHaveLength(1);
    expect(sentTo(env.wa, c)[0].text).toMatch(/closed/i);
    // Next morning 9:30 AM: open again and answering.
    expect(await handleInbound(msg(c, "car decoration price?"), new Date("2026-12-17T04:00:00Z"))).toBe("answered");
    // That night: closed again, so the closed line goes out once more.
    expect(await handleInbound(msg(c, "hi"), new Date("2026-12-17T16:30:00Z"))).toBe("closed_notice");
  });

  it("handles overnight hours", async () => {
    const { isOpen, defaultBusinessHours } = await import("@/lib/hours");
    const h = defaultBusinessHours();
    h.fri = { closed: false, open: "18:00", close: "02:00" };
    // Friday 11 PM India = 17:30 UTC Friday; Saturday 1 AM India = 19:30 UTC Friday.
    expect(isOpen(h, new Date("2026-12-18T17:30:00Z"))).toBe(true);
    expect(isOpen(h, new Date("2026-12-18T19:30:00Z"))).toBe(true);
    // Saturday 3 AM India: closed.
    expect(isOpen(h, new Date("2026-12-18T21:30:00Z"))).toBe(false);
  });

  it("treats the same open and close time as open all day", async () => {
    const { isOpen, defaultBusinessHours } = await import("@/lib/hours");
    const h = defaultBusinessHours();
    h.wed = { closed: false, open: "00:00", close: "00:00" };
    // Wednesday 10:30 PM India time.
    expect(isOpen(h, new Date("2026-12-16T17:00:00Z"))).toBe(true);
  });
});

describe("STOP and START", () => {
  it("opts out, stays silent, and opts back in", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "STOP"), at(0))).toBe("opted_out");
    expect(sentTo(env.wa, c)).toHaveLength(1);
    expect(await handleInbound(msg(c, "car decoration price?"), at(1))).toBe("opted_out");
    expect(await handleInbound(msg(c, "stop"), at(2))).toBe("opted_out");
    expect(sentTo(env.wa, c)).toHaveLength(1);
    expect(await handleInbound(msg(c, "START"), at(3))).toBe("opted_in");
    expect(await handleInbound(msg(c, "car decoration price?"), at(4))).toBe("answered");
  });

  it("does not treat a sentence containing stop as an opt-out", async () => {
    const c = newCustomer();
    expect(await handleInbound(msg(c, "which bus stop is near your shop?"), at(0))).not.toBe("opted_out");
  });
});

describe("sample photos", () => {
  it("sends 5 at a time and asks before sending more", async () => {
    // 12 sample photos.
    for (let i = 0; i < 12; i++) {
      const key = `${env.shopId}/sample/${i}.jpg`;
      await env.store.put(key, new Uint8Array([0xff, 0xd8, 0xff, i]));
      await env.db.query(
        `insert into shop_files (shop_id, kind, file_name, mime, size_bytes, storage_path, position)
         values ($1, 'sample', $2, 'image/jpeg', 4, $3, $4)`,
        [env.shopId, `s${i}.jpg`, key, i],
      );
    }
    const c = newCustomer();
    expect(await handleInbound(msg(c, "Can I see sample photos?"), at(0))).toBe("samples");
    let sent = sentTo(env.wa, c);
    expect(sent.filter((m) => m.kind === "image")).toHaveLength(5);
    expect(sent[sent.length - 1].kind).toBe("text");

    expect(await handleInbound(msg(c, "yes"), at(1))).toBe("samples");
    sent = sentTo(env.wa, c);
    expect(sent.filter((m) => m.kind === "image")).toHaveLength(10);

    expect(await handleInbound(msg(c, "ok"), at(2))).toBe("samples");
    sent = sentTo(env.wa, c);
    expect(sent.filter((m) => m.kind === "image")).toHaveLength(12);
    // All 12 sent: no "want more?" after the last batch.
    expect(sent[sent.length - 1].kind).toBe("image");

    // Uploaded media is reused, not uploaded again.
    const media = await env.db.query<{ n: number }>(
      "select count(*)::int as n from shop_files where shop_id = $1 and meta_media_id is not null",
      [env.shopId],
    );
    expect(media.rows[0].n).toBe(12);
    await env.db.query("delete from shop_files where shop_id = $1", [env.shopId]);
  });
});

describe("tidyReply", () => {
  it("keeps 3 lines and WhatsApp bold", () => {
    expect(tidyReply("## Hi\n**Price** is 100\nline3\nline4")).toBe("Hi\n*Price* is 100\nline3");
  });
  it("cuts long replies", () => {
    expect(tidyReply("a".repeat(1000)).length).toBeLessThanOrEqual(401);
  });
});
