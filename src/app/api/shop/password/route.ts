import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireShopApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { checkShopLogin, setSessionCookie } from "@/lib/auth";
import { passwordSchema } from "@/lib/validate";

export const runtime = "nodejs";

const schema = z.object({ current: z.string().min(1).max(200), next: passwordSchema });

export async function POST(req: NextRequest) {
  try {
    const shop = await requireShopApi(req, { allowPasswordChange: true });
    const body = await readJson(req, schema);
    if (!(await checkShopLogin(shop.login_id, body.current))) throw new HttpError(400, "Your current password is wrong.");
    if (body.current === body.next) throw new HttpError(400, "Choose a new password that's different from the old one.");
    const db = await getDb();
    const r = await db.query<{ session_version: number }>(
      `update shops set password_hash = $2, must_change_password = false, session_version = session_version + 1
       where id = $1 returning session_version`,
      [shop.id, await hashPassword(body.next)],
    );
    await setSessionCookie({ sub: shop.id, role: "shop", ver: r.rows[0].session_version });
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
