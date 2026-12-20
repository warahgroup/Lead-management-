import { after, type NextRequest } from "next/server";
import { config } from "@/lib/config";
import { timingSafeEqualStr } from "@/lib/crypto";
import { handleInstagramEcho, handleInstagramInbound } from "@/lib/bot/engine";
import { followUps } from "@/lib/jobs";
import { parseIgWebhook } from "@/lib/instagram/webhook";
import { verifySignature } from "@/lib/whatsapp/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Meta calls GET once to check the URL.
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = config.igVerifyToken;
  if (p.get("hub.mode") === "subscribe" && token && timingSafeEqualStr(p.get("hub.verify_token") ?? "", token)) {
    return new Response(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

let lastFollowUps = 0;

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new Response("Too large", { status: 413 });

  const secret = config.igAppSecret;
  if (secret) {
    if (!verifySignature(raw, req.headers.get("x-hub-signature-256"), secret)) return new Response("Bad signature", { status: 401 });
  } else if (!(config.demo && !config.isProduction)) {
    return new Response("Webhook secret not configured", { status: 503 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const parsed = parseIgWebhook(body);

  after(async () => {
    const now = new Date();
    for (const msg of parsed.messages) await handleInstagramInbound(msg, now).catch((e) => console.error("ig inbound", e));
    if (parsed.echoes.length) {
      // Our own replies echo back too. Wait a moment so their ids are saved
      // first and only the shopkeeper's typed replies pause the bot.
      await new Promise((r) => setTimeout(r, 3000));
      for (const echo of parsed.echoes) await handleInstagramEcho(echo, now).catch((e) => console.error("ig echo", e));
    }
    if (Date.now() - lastFollowUps > 10 * 60 * 1000) {
      lastFollowUps = Date.now();
      await followUps(now).catch((e) => console.error("follow-ups", e));
    }
  });
  return new Response("EVENT_RECEIVED", { status: 200 });
}
