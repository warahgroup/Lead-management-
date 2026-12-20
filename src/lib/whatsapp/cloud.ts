import { config } from "../config";
import type { PhoneHealth, SenderCtx, WhatsAppClient } from "./types";

// Meta WhatsApp Cloud API over plain HTTPS. No retries in a loop: one attempt,
// and a clear error if Meta says no.

export class GraphError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: number,
  ) {
    super(message);
  }
}

function base(): string {
  return `https://graph.facebook.com/${config.graphVersion}`;
}

async function graph<T>(path: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok || body.error) {
    throw new GraphError(body.error?.message ?? `Meta API error ${res.status}`, res.status, body.error?.code);
  }
  return body;
}

function jsonInit(payload: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
}

export class CloudWhatsApp implements WhatsAppClient {
  async sendText(ctx: SenderCtx, to: string, text: string): Promise<void> {
    await graph(`/${ctx.phoneNumberId}/messages`, ctx.token, jsonInit({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { body: text, preview_url: false },
    }));
  }

  async sendImage(ctx: SenderCtx, to: string, mediaId: string, caption?: string): Promise<void> {
    await graph(`/${ctx.phoneNumberId}/messages`, ctx.token, jsonInit({
      messaging_product: "whatsapp",
      to,
      type: "image",
      image: caption ? { id: mediaId, caption } : { id: mediaId },
    }));
  }

  async sendDocument(ctx: SenderCtx, to: string, mediaId: string, filename: string, caption?: string): Promise<void> {
    await graph(`/${ctx.phoneNumberId}/messages`, ctx.token, jsonInit({
      messaging_product: "whatsapp",
      to,
      type: "document",
      document: { id: mediaId, filename, ...(caption ? { caption } : {}) },
    }));
  }

  async uploadMedia(ctx: SenderCtx, bytes: Uint8Array, mime: string, filename: string): Promise<string> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mime);
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
    const r = await graph<{ id: string }>(`/${ctx.phoneNumberId}/media`, ctx.token, { method: "POST", body: form });
    return r.id;
  }

  async sendTemplate(ctx: SenderCtx, to: string, name: string, lang: string, bodyParams: string[]): Promise<void> {
    await graph(`/${ctx.phoneNumberId}/messages`, ctx.token, jsonInit({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name,
        language: { code: lang },
        components: bodyParams.length
          ? [{ type: "body", parameters: bodyParams.map((t) => ({ type: "text", text: t })) }]
          : [],
      },
    }));
  }

  async getPhoneHealth(ctx: SenderCtx): Promise<PhoneHealth> {
    const r = await graph<{ quality_rating?: string; messaging_limit_tier?: string; throughput?: unknown }>(
      `/${ctx.phoneNumberId}?fields=quality_rating,messaging_limit_tier`,
      ctx.token,
    );
    return { qualityRating: r.quality_rating ?? null, messagingLimit: r.messaging_limit_tier ?? null };
  }

  async exchangeCode(code: string): Promise<string> {
    if (!config.metaAppId || !config.metaAppSecret) throw new Error("META_APP_ID and META_APP_SECRET are not set");
    const params = new URLSearchParams({
      client_id: config.metaAppId,
      client_secret: config.metaAppSecret,
      code,
    });
    const res = await fetch(`${base()}/oauth/access_token?${params}`, { signal: AbortSignal.timeout(20_000) });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; error?: { message?: string } };
    if (!res.ok || !body.access_token) throw new GraphError(body.error?.message ?? "Code exchange failed", res.status);
    return body.access_token;
  }

  async subscribeApp(wabaId: string, token: string): Promise<void> {
    await graph(`/${wabaId}/subscribed_apps`, token, { method: "POST" });
  }

  async registerNumber(phoneNumberId: string, token: string, pin: string): Promise<void> {
    await graph(`/${phoneNumberId}/register`, token, jsonInit({ messaging_product: "whatsapp", pin }));
  }

  async startHistorySync(phoneNumberId: string, token: string): Promise<void> {
    await graph(`/${phoneNumberId}/smb_app_data`, token, jsonInit({ messaging_product: "whatsapp", sync_type: "smb_app_state_sync" }));
    await graph(`/${phoneNumberId}/smb_app_data`, token, jsonInit({ messaging_product: "whatsapp", sync_type: "history" }));
  }
}
