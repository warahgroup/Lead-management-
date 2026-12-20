import { config } from "../config";
import type { IgAccount, IgCtx, InstagramClient } from "./types";

// Instagram API with Instagram Login (graph.instagram.com). Needs the
// instagram_business_basic and instagram_business_manage_messages permissions;
// serving other shops' accounts needs Advanced Access through Meta app review.

export class IgError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: number,
  ) {
    super(message);
  }
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number }; error_message?: string } & T;
  if (!res.ok || body.error || body.error_message) {
    throw new IgError(body.error?.message ?? body.error_message ?? `Instagram API error ${res.status}`, res.status, body.error?.code);
  }
  return body;
}

function graph(path: string): string {
  return `https://graph.instagram.com/${config.graphVersion}${path}`;
}

export class CloudInstagram implements InstagramClient {
  async sendText(ctx: IgCtx, toIgsid: string, text: string): Promise<string> {
    // Instagram's limit is 1,000 bytes of text.
    let t = text;
    while (Buffer.byteLength(t, "utf8") > 1000) t = t.slice(0, -10);
    const r = await call<{ message_id?: string }>(graph(`/${ctx.igUserId}/messages`), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ctx.token}` },
      body: JSON.stringify({ recipient: { id: toIgsid }, message: { text: t } }),
    });
    return r.message_id ?? "";
  }

  async exchangeCode(code: string, redirectUri: string): Promise<IgAccount> {
    if (!config.igAppId || !config.igAppSecret) throw new Error("INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET are not set");
    const form = new URLSearchParams({
      client_id: config.igAppId,
      client_secret: config.igAppSecret,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    });
    const short = await call<{ access_token: string; user_id: string | number }>("https://api.instagram.com/oauth/access_token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const long = await call<{ access_token: string }>(
      `https://graph.instagram.com/access_token?${new URLSearchParams({
        grant_type: "ig_exchange_token",
        client_secret: config.igAppSecret,
        access_token: short.access_token,
      })}`,
    );
    const me = await call<{ user_id?: string | number; id?: string; username?: string }>(
      `${graph("/me")}?${new URLSearchParams({ fields: "user_id,username", access_token: long.access_token })}`,
    );
    const igUserId = String(me.user_id ?? short.user_id ?? me.id ?? "");
    if (!igUserId) throw new IgError("Instagram didn't return the account id", 500);
    return { igUserId, username: me.username ?? "", token: long.access_token };
  }

  async subscribe(ctx: IgCtx): Promise<void> {
    await call(`${graph("/me/subscribed_apps")}?${new URLSearchParams({ subscribed_fields: "messages", access_token: ctx.token })}`, {
      method: "POST",
    });
  }

  async refreshToken(token: string): Promise<string> {
    const r = await call<{ access_token: string }>(
      `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token })}`,
    );
    return r.access_token;
  }

  async profileName(ctx: IgCtx, igsid: string): Promise<string | null> {
    try {
      const r = await call<{ name?: string; username?: string }>(
        `${graph(`/${igsid}`)}?${new URLSearchParams({ fields: "name,username", access_token: ctx.token })}`,
      );
      return r.name || r.username || null;
    } catch {
      return null;
    }
  }
}
