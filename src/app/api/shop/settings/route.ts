import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, json, readJson, requireShopApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { masterPromptSchema, phoneSchema, qaSchema } from "@/lib/validate";

export const runtime = "nodejs";

const schema = z.object({
  masterPrompt: masterPromptSchema.optional(),
  qa: qaSchema.optional(),
  ownerPhone: phoneSchema.optional(),
});

export async function PUT(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const body = await readJson(req, schema);
    const db = await getDb();
    await db.query(
      `update shops set
         master_prompt = coalesce($2, master_prompt),
         qa = coalesce($3::jsonb, qa),
         owner_phone = case when $4::boolean then $5 else owner_phone end
       where id = $1`,
      [
        shop.id,
        body.masterPrompt ?? null,
        body.qa ? JSON.stringify(body.qa) : null,
        body.ownerPhone !== undefined,
        body.ownerPhone ?? null,
      ],
    );
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
