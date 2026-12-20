import type { NextRequest } from "next/server";
import { z } from "zod";
import { assertSameOrigin, errorResponse, HttpError, ipOf, json, rateLimit, readJson } from "@/lib/http";
import { checkAdminLogin, checkShopLogin, recordAttempt, setSessionCookie, tooManyFailures } from "@/lib/auth";

export const runtime = "nodejs";

const schema = z.object({
  as: z.enum(["shop", "admin"]),
  loginId: z.string().trim().toLowerCase().min(1, "Enter your login ID.").max(60),
  password: z.string().min(1, "Enter your password.").max(200),
});

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    rateLimit(`login-ip:${ipOf(req)}`, 20, 15 * 60 * 1000);
    const body = await readJson(req, schema);
    const key = `${body.as}:${body.loginId}`;
    if (await tooManyFailures(key)) {
      throw new HttpError(429, "Too many wrong tries. Please wait 15 minutes and try again.");
    }
    if (body.as === "admin") {
      const id = await checkAdminLogin(body.loginId, body.password);
      await recordAttempt(key, Boolean(id));
      if (!id) throw new HttpError(401, "Wrong login ID or password.");
      await setSessionCookie({ sub: id, role: "admin", ver: 1 });
      return json({ ok: true, next: "/admin" });
    }
    const shop = await checkShopLogin(body.loginId, body.password);
    await recordAttempt(key, Boolean(shop));
    if (!shop) throw new HttpError(401, "Wrong login ID or password.");
    await setSessionCookie({ sub: shop.id, role: "shop", ver: shop.ver });
    return json({ ok: true, next: "/shop" });
  } catch (err) {
    return errorResponse(err);
  }
}
