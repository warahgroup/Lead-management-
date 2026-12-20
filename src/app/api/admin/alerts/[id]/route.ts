import type { NextRequest } from "next/server";
import { errorResponse, json, requireAdminApi } from "@/lib/http";
import { getDb } from "@/lib/db";
import { uuidSchema } from "@/lib/validate";

export const runtime = "nodejs";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    const db = await getDb();
    await db.query("update admin_alerts set resolved = true where id = $1", [id]);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
