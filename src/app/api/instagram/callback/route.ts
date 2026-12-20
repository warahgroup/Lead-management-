import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { getShopSession } from "@/lib/auth";
import { config } from "@/lib/config";
import { encrypt, timingSafeEqualStr } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { getInstagram } from "@/lib/instagram";
import { addAdminAlert } from "@/lib/repo";

export const runtime = "nodejs";
export const maxDuration = 60;

// Instagram sends the shopkeeper back here after they log in and allow access.
export async function GET(req: NextRequest) {
  const home = new URL("/shop", config.appUrl);
  const fail = (why: string) => {
    home.searchParams.set("ig", why);
    return NextResponse.redirect(home);
  };
  const shop = await getShopSession();
  if (!shop) return NextResponse.redirect(new URL("/login", config.appUrl));

  const jar = await cookies();
  const saved = jar.get("ig_state")?.value ?? "";
  jar.delete("ig_state");
  const [state, shopId] = saved.split(".");
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return fail("cancelled");
  const code = p.get("code");
  if (!code || !state || !shopId || shopId !== shop.id || !timingSafeEqualStr(p.get("state") ?? "", state)) return fail("expired");

  try {
    const ig = getInstagram();
    const account = await ig.exchangeCode(code.replace(/#_$/, ""), config.igRedirectUri);
    const db = await getDb();
    const taken = await db.query("select id from shops where ig_user_id = $1 and id <> $2", [account.igUserId, shop.id]);
    if (taken.rows.length) return fail("taken");
    await ig.subscribe({ igUserId: account.igUserId, token: account.token });
    await db.query(
      `update shops set ig_user_id = $2, ig_username = $3, ig_token_enc = $4, ig_connected_at = now(), ig_token_refreshed_at = now() where id = $1`,
      [shop.id, account.igUserId, account.username.slice(0, 60), encrypt(account.token)],
    );
    await addAdminAlert(shop.id, "instagram", `${shop.name} connected Instagram${account.username ? ` (@${account.username})` : ""}.`);
    home.searchParams.set("ig", "connected");
    return NextResponse.redirect(home);
  } catch (err) {
    console.error("Instagram connect failed:", (err as Error).message);
    await addAdminAlert(shop.id, "instagram", `${shop.name}: Instagram connect failed (${(err as Error).message.slice(0, 150)}).`);
    return fail("failed");
  }
}
