import { after, type NextRequest } from "next/server";
import { config } from "@/lib/config";
import { timingSafeEqualStr } from "@/lib/crypto";
import { handleEcho, handleInbound } from "@/lib/bot/engine";
import { cleanup, followUps, handleBotNumberMessage, handleHealthEvent, handleTemplateEvent } from "@/lib/jobs";
import { parseWebhook, verifySignature } from "@/lib/whatsapp/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Meta calls GET once to check the URL.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = config.metaVerifyToken;
  if (p.get("hub.mode") === "subscribe" && token && timingSafeEqualStr(p.get("hub.verify_token") ?? "", token)) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

let lastCleanup = 0;
let lastFollowUps = 0;

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new Response("Too large", { status: 413 });

  const secret = config.metaAppSecret;
  if (secret) {
    if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), secret)) {
      return new Response("Bad signature", { status: 401 });
    }
  } else if (!(config.demo && !config.isProduction)) {
    // Never accept unsigned webhooks outside local demo.
    return new Response("Webhook secret not configured", { status: 503 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const parsed = parseWebhook(body);

  // Answer Meta at once; do the work right after the response.
  after(async () => {
    const now = new Date();
    for (const echo of parsed.echoes) await handleEcho(echo, now).catch((e) => console.error("echo", e));
    for (const ev of parsed.health) await handleHealthEvent(ev).catch((e) => console.error("health", e));
    for (const ev of parsed.templates) await handleTemplateEvent(ev, now).catch((e) => console.error("template", e));
    for (const msg of parsed.messages) {
      if (config.botPhoneNumberId && msg.phoneNumberId === config.botPhoneNumberId) {
        await handleBotNumberMessage(msg, now).catch((e) => console.error("bot number", e));
      } else {
        await handleInbound(msg, now).catch((e) => console.error("inbound", e));
      }
    }
    // Follow-ups also have their own daily job; this sends the ones that fall due in between.
    if (Date.now() - lastFollowUps > 10 * 60 * 1000) {
      lastFollowUps = Date.now();
      await followUps(now).catch((e) => console.error("follow-ups", e));
    }
    if (Date.now() - lastCleanup > 10 * 60 * 1000) {
      lastCleanup = Date.now();
      await cleanup(now).catch((e) => console.error("cleanup", e));
    }
  });

  return new Response("OK", { status: 200 });
}
