import type { NextRequest } from "next/server";
import { errorResponse, HttpError, json, requireAdminApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { generatePassword, hashPassword } from "@/lib/crypto";
import { uuidSchema } from "@/lib/validate";

export const runtime = "nodejs";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    const password = generatePassword();
    const db = await getDb();
    const r = await db.query<{ login_id: string }>(
      `update shops set password_hash = $2, must_change_password = true, session_version = session_version + 1
       where id = $1 returning login_id`,
      [id, await hashPassword(password)],
    );
    if (!r.rows[0]) throw new HttpError(404, "Shop not found");
    return json({ ok: true, loginId: r.rows[0].login_id, password });
  } catch (err) {
    return errorResponse(err);
  }
}
