import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireAdminApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { generatePassword, hashPassword } from "@/lib/crypto";
import { loginIdSchema, phoneSchema } from "@/lib/validate";
import { defaultBusinessHours } from "@/lib/hours";
import { LIMITS } from "@/lib/config";
import { riskyCategory } from "@/lib/risk";
import { addAdminAlert } from "@/lib/repo";

export const runtime = "nodejs";

const schema = z.object({
  name: z.string().trim().min(2, "Enter the shop name.").max(80),
  loginId: loginIdSchema,
  ownerPhone: phoneSchema.optional(),
  category: z.string().trim().max(120).default(""),
  approve: z.boolean().default(true),
});

// Raghul creates each shopkeeper's login. The temporary password is shown once.
export async function POST(req: NextRequest) {
  try {
    await requireAdminApi(req);
    const body = await readJson(req, schema);
    const db = await getDb();
    const exists = await db.query("select 1 from shops where login_id = $1 union select 1 from admins where login_id = $1", [body.loginId]);
    if (exists.rows.length) throw new HttpError(409, "That login ID is taken. Try another.");
    const password = generatePassword();
    // High-risk goods: create the login but keep it waiting for approval.
    const risky = riskyCategory(body.category);
    const approve = body.approve && risky.length === 0;
    const r = await db.query<{ id: string }>(
      `insert into shops (name, login_id, password_hash, owner_phone, status, approved_at, business_hours, daily_limit, category)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        body.name,
        body.loginId,
        await hashPassword(password),
        body.ownerPhone ?? null,
        approve ? "approved" : "pending",
        approve ? new Date() : null,
        JSON.stringify(defaultBusinessHours()),
        LIMITS.defaultDailyLimit,
        body.category,
      ],
    );
    if (risky.length) {
      await addAdminAlert(r.rows[0].id, "risky_category", `${body.name} sells "${body.category}" (${risky.join(", ")}). These goods can get a WhatsApp number restricted. Check before approving.`);
    }
    return json({ ok: true, id: r.rows[0].id, loginId: body.loginId, password, approved: approve, risky });
  } catch (err) {
    return errorResponse(err);
  }
}
