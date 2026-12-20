import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireAdminApi } from "@/lib/http";
import { config } from "@/lib/config";
import { handleEcho, handleInbound } from "@/lib/bot/engine";
import { getShop } from "@/lib/repo";
import { getWhatsApp } from "@/lib/whatsapp";
import { MockWhatsApp } from "@/lib/whatsapp/mock";
import { normalizePhone, uuidSchema } from "@/lib/validate";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  shopId: uuidSchema,
  // Same as a real customer: a 10-digit Indian number gets +91 in front.
  from: z.string().max(20).transform((v, ctx) => normalizePhone(v) ?? (ctx.addIssue({ code: "custom", message: "Enter a valid number, like 98765 43210." }), z.NEVER)),
  kind: z.enum(["text", "media", "shopkeeper"]),
  text: z.string().max(2000).default(""),
});

// Demo only: play a customer (or the shopkeeper) and see exactly what the live
// bot would send, with every rule applied (hours, limits, pause, STOP).
export async function POST(req: NextRequest) {
  try {
    await requireAdminApi(req);
    if (!config.useMockWhatsapp) throw new HttpError(404, "Not available once WhatsApp is connected");
    const body = await readJson(req, schema);
    const shop = await getShop(body.shopId);
    if (!shop?.phone_number_id) throw new HttpError(400, "This shop hasn't connected WhatsApp yet.");
    const wa = getWhatsApp() as MockWhatsApp;
    const before = wa.outbox.length;
    let outcome: string;
    if (body.kind === "shopkeeper") {
      outcome = await handleEcho({ phoneNumberId: shop.phone_number_id, to: body.from, timestamp: new Date() });
    } else {
      outcome = await handleInbound({
        phoneNumberId: shop.phone_number_id,
        from: body.from,
        wamid: `sim-${crypto.randomUUID()}`,
        timestamp: new Date(),
        kind: body.kind === "media" ? "media" : "text",
        text: body.kind === "media" ? "" : body.text,
      });
    }
    return json({ outcome, sent: wa.outbox.slice(before), customer: body.from });
  } catch (err) {
    return errorResponse(err);
  }
}
