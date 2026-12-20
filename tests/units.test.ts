import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { assertSameOrigin } from "@/lib/http";
import { describe, expect, it } from "vitest";
import { detectLanguage } from "@/lib/bot/language";
import { isStop, isYes } from "@/lib/bot/intents";
import { verifySignature, parseWebhook } from "@/lib/whatsapp/webhook";
import { sniff } from "@/lib/files";
import { computeStatement, statementsCsv } from "@/lib/billing";
import { encrypt, decrypt, decryptOrNull } from "@/lib/crypto";
import { closedSince, defaultBusinessHours, isOpen } from "@/lib/hours";

describe("language", () => {
  it("detects Tamil script", () => expect(detectLanguage("விலை என்ன?")).toBe("ta"));
  it("detects Tanglish", () => {
    expect(detectLanguage("car decoration evlo aagum?")).toBe("tanglish");
    expect(detectLanguage("stage decoration ku enna rate")).toBe("tanglish");
    expect(detectLanguage("Sunday kadai open irukka")).toBe("tanglish");
  });
  it("keeps English as English", () => {
    expect(detectLanguage("What is the rate for advance booking?")).toBe("en");
    expect(detectLanguage("Do you deliver to Trichy?")).toBe("en");
    expect(detectLanguage("hi")).toBe("en");
  });
});

describe("intents", () => {
  it("STOP only on the whole message", () => {
    expect(isStop("STOP")).toBe(true);
    expect(isStop(" stop. ")).toBe(true);
    expect(isStop("please stop the music at the function")).toBe(false);
  });
  it("yes words", () => {
    for (const w of ["yes", "Ok", "aama", "sari", "ஆம்", "podunga"]) expect(isYes(w)).toBe(true);
    expect(isYes("no")).toBe(false);
  });
});

describe("webhook", () => {
  const secret = "test-secret";
  const body = JSON.stringify({ hello: "world" });
  const sig = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
  it("accepts a correct signature", () => expect(verifySignature(body, sig, secret)).toBe(true));
  it("rejects a wrong or missing signature", () => {
    expect(verifySignature(body, sig.replace(/.$/, "0"), secret)).toBe(false);
    expect(verifySignature(body + " ", sig, secret)).toBe(false);
    expect(verifySignature(body, null, secret)).toBe(false);
  });
  it("parses messages, echoes and quality updates", () => {
    const p = parseWebhook({
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "PN1" },
                messages: [
                  { from: "919999999999", id: "w1", timestamp: "1700000000", type: "text", text: { body: "hi" } },
                  { from: "919999999999", id: "w2", timestamp: "1700000001", type: "image", image: { id: "m" } },
                ],
              },
            },
            {
              field: "smb_message_echoes",
              value: {
                metadata: { phone_number_id: "PN1" },
                message_echoes: [{ from: "PN", to: "919999999999", id: "e1", timestamp: "1700000002", type: "text" }],
              },
            },
            {
              field: "phone_number_quality_update",
              value: { display_phone_number: "919000000000", event: "DOWNGRADE", current_limit: "TIER_250" },
            },
          ],
        },
      ],
    });
    expect(p.messages).toHaveLength(2);
    expect(p.messages[0]).toMatchObject({ phoneNumberId: "PN1", kind: "text", text: "hi" });
    expect(p.messages[1].kind).toBe("media");
    expect(p.echoes).toHaveLength(1);
    expect(p.echoes[0].to).toBe("919999999999");
    expect(p.health).toHaveLength(1);
  });
  it("ignores junk", () => {
    expect(parseWebhook(null).messages).toHaveLength(0);
    expect(parseWebhook({ entry: "x" }).messages).toHaveLength(0);
  });
});

describe("upload checks", () => {
  it("knows real files by their bytes", () => {
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "a.jpg")?.mime).toBe("image/jpeg");
    expect(sniff(new TextEncoder().encode("%PDF-1.7"), "a.pdf")?.mime).toBe("application/pdf");
  });
  it("rejects disguised files", () => {
    expect(sniff(new TextEncoder().encode("<script>alert(1)</script>"), "a.jpg")).toBeNull();
    expect(sniff(new TextEncoder().encode("MZ executable"), "a.pdf")).toBeNull();
  });
});

describe("statement", () => {
  it("adds 20% to the real cost", () => {
    const s = computeStatement({ llmCostUsd: 10, usdToInr: 85, alertCostInr: 15, replies: 50, allReplies: 100, hostingMonthlyInr: 2000, freeMonth: false });
    expect(s.llm).toBe(850);
    expect(s.hosting).toBe(1000);
    expect(s.subtotal).toBe(1865);
    expect(s.markup).toBe(373);
    expect(s.total).toBe(2238);
  });
  it("charges nothing in the first month", () => {
    const s = computeStatement({ llmCostUsd: 10, usdToInr: 85, alertCostInr: 0, replies: 1, allReplies: 1, hostingMonthlyInr: 0, freeMonth: true });
    expect(s.total).toBe(0);
    expect(s.subtotal).toBe(850);
  });
  it("guards the CSV against spreadsheet formulas", () => {
    const csv = statementsCsv([
      { shop_id: "x", shop_name: "=HYPERLINK(1)", month: "2026-12-01", replies: 1, input_tokens: 1, output_tokens: 1, llm_cost_inr: 1, alert_cost_inr: 0, hosting_share_inr: 0, subtotal_inr: 1, markup_inr: 0.2, total_inr: 1.2, free_month: false },
    ]);
    expect(csv).not.toMatch(/,=HYPERLINK/);
    expect(csv).toContain("'=HYPERLINK");
  });
});

describe("encryption", () => {
  it("round-trips and rejects tampering", () => {
    const t = encrypt("secret memory");
    expect(decrypt(t)).toBe("secret memory");
    const parts = t.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(decryptOrNull(parts.join("."))).toBeNull();
  });
});

describe("closed spells", () => {
  it("finds when the shop closed", () => {
    const h = defaultBusinessHours();
    const night = new Date("2026-12-16T18:00:00Z"); // 11:30 PM India
    expect(isOpen(h, night)).toBe(false);
    expect(closedSince(h, night).toISOString()).toBe("2026-12-16T15:30:00.000Z"); // 9 PM India
  });
});

describe("same-origin check", () => {
  const req = (h: Record<string, string>) =>
    new NextRequest("http://localhost:3000/api/x", { method: "POST", headers: { host: "localhost:3000", ...h } });
  it("allows same-origin requests with or without an Origin header", () => {
    expect(() => assertSameOrigin(req({ origin: "http://localhost:3000" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ "sec-fetch-site": "same-origin" }))).not.toThrow();
    expect(() => assertSameOrigin(req({ referer: "http://localhost:3000/login" }))).not.toThrow();
  });
  it("blocks other sites and requests with no sign of where they came from", () => {
    expect(() => assertSameOrigin(req({ origin: "https://evil.example" }))).toThrow();
    expect(() => assertSameOrigin(req({ "sec-fetch-site": "cross-site", origin: "http://localhost:3000" }))).toThrow();
    expect(() => assertSameOrigin(req({ referer: "https://evil.example/x" }))).toThrow();
    expect(() => assertSameOrigin(req({}))).toThrow();
  });
});
