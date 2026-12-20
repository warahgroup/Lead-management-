import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getShopSession } from "@/lib/auth";
import { config } from "@/lib/config";
import { encrypt } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { addAdminAlert } from "@/lib/repo";
import { errorResponse, json, rateLimit, requireShopApi, HttpError } from "@/lib/http";

export const runtime = "nodejs";

const IG_STATE_COOKIE = "ig_state";

// One tap: the shopkeeper presses "Connect Instagram" and is sent to
// Instagram's own login page (the app never sees their password). Demo mode
// connects a pretend account straight away.
export async function GET(req: NextRequest) {
  const shop = await getShopSession();
  const home = new URL("/shop", config.appUrl);
  if (!shop || shop.must_change_password) return NextResponse.redirect(new URL("/login", config.appUrl));
  if (shop.status !== "approved") {
    home.searchParams.set("ig", "not-approved");
    return NextResponse.redirect(home);
  }
  rateLimit(`ig-connect:${shop.id}`, 10, 60 * 60 * 1000);

  if (config.useMockInstagram) {
    const db = await getDb();
    await db.query(
      `update shops set ig_user_id = coalesce(ig_user_id, $2), ig_username = coalesce(ig_username, $3), ig_token_enc = $4,
         ig_connected_at = coalesce(ig_connected_at, now()), ig_token_refreshed_at = now() where id = $1`,
      [shop.id, `demo-ig-${shop.id.slice(0, 8)}`, shop.login_id.replace(/[^a-z0-9._]/g, "_").slice(0, 30), encrypt("mock-ig-token")],
    );
    home.searchParams.set("ig", "connected");
    return NextResponse.redirect(home);
  }
  if (!config.igAppId) {
    home.searchParams.set("ig", "not-set-up");
    return NextResponse.redirect(home);
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const jar = await cookies();
  jar.set(IG_STATE_COOKIE, `${state}.${shop.id}`, {
    httpOnly: true,
    secure: config.isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("enable_fb_login", "0");
  url.searchParams.set("force_authentication", "1");
  url.searchParams.set("client_id", config.igAppId);
  url.searchParams.set("redirect_uri", config.igRedirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "instagram_business_basic,instagram_business_manage_messages");
  url.searchParams.set("state", state);
  void req;
  return NextResponse.redirect(url);
}

/** Disconnect: the bot stops answering on Instagram. */
export async function DELETE(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const db = await getDb();
    if (!shop.ig_user_id) throw new HttpError(400, "Instagram isn't connected.");
    await db.query(
      "update shops set ig_user_id = null, ig_username = null, ig_token_enc = null, ig_connected_at = null, ig_token_refreshed_at = null where id = $1",
      [shop.id],
    );
    await addAdminAlert(shop.id, "instagram", `${shop.name} disconnected Instagram.`);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
