import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, json, readJson, requireShopApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { hoursSchema } from "@/lib/validate";

export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const body = await readJson(req, z.object({ hours: hoursSchema }));
    const db = await getDb();
    await db.query("update shops set business_hours = $2 where id = $1", [shop.id, JSON.stringify(body.hours)]);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
