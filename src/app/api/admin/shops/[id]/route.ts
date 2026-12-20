import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireAdminApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { getShop } from "@/lib/repo";
import { getStore } from "@/lib/storage";
import { masterPromptSchema, phoneSchema, uuidSchema } from "@/lib/validate";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  approved: z.boolean().optional(),
  botEnabled: z.boolean().optional(),
  dailyLimit: z.number().int().min(1).max(200).optional(),
  masterPrompt: masterPromptSchema.optional(),
  ownerPhone: phoneSchema.optional(),
  category: z.string().trim().max(120).optional(),
  resumeFollowUps: z.literal(true).optional(),
});

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    await requireAdminApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    const body = await readJson(req, schema);
    const shop = await getShop(id);
    if (!shop) throw new HttpError(404, "Shop not found");
    const db = await getDb();
    await db.query(
      `update shops set
         name = coalesce($2, name),
         status = case when $3::boolean is null then status when $3 then 'approved' else 'pending' end,
         approved_at = case when $3::boolean is true and approved_at is null then now() else approved_at end,
         bot_enabled = coalesce($4, bot_enabled),
         daily_limit = coalesce($5, daily_limit),
         master_prompt = coalesce($6, master_prompt),
         owner_phone = case when $7::boolean then $8 else owner_phone end,
         category = coalesce($9, category),
         followups_paused_until = case when $10::boolean then null else followups_paused_until end,
         followups_paused_reason = case when $10::boolean then null else followups_paused_reason end
       where id = $1`,
      [
        id,
        body.name ?? null,
        body.approved ?? null,
        body.botEnabled ?? null,
        body.dailyLimit ?? null,
        body.masterPrompt ?? null,
        body.ownerPhone !== undefined,
        body.ownerPhone ?? null,
        body.category ?? null,
        body.resumeFollowUps === true,
      ],
    );
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

// Removes a shop and everything stored for it. Needs the shop's login ID typed as confirmation.
export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    await requireAdminApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    const body = await readJson(req, z.object({ confirm: z.string() }));
    const shop = await getShop(id);
    if (!shop) throw new HttpError(404, "Shop not found");
    if (body.confirm.trim().toLowerCase() !== shop.login_id) throw new HttpError(400, "Type the shop's login ID to confirm.");
    const db = await getDb();
    const files = await db.query<{ storage_path: string }>("select storage_path from shop_files where shop_id = $1", [id]);
    await db.query("delete from shops where id = $1", [id]);
    for (const f of files.rows) await getStore().remove(f.storage_path).catch(() => undefined);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
