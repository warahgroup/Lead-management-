import type { NextRequest } from "next/server";
import { errorResponse, json, readJson, requireShopApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { leadSettingsSchema } from "@/lib/leads/settings";

export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const body = await readJson(req, leadSettingsSchema);
    const db = await getDb();
    await db.query("update shops set lead_settings = $2 where id = $1", [shop.id, JSON.stringify(body)]);
    if (!body.followUps || !body.enabled) {
      await db.query("update follow_ups set status = 'cancelled', reason = 'follow-ups switched off' where shop_id = $1 and status = 'planned' and kind <> 'task'", [shop.id]);
    }
    return json({ ok: true, settings: body });
  } catch (err) {
    return errorResponse(err);
  }
}
