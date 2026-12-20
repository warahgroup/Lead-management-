import type { NextRequest } from "next/server";
import { errorResponse, HttpError, json, requireShopApi } from "@/lib/http";
import { uuidSchema } from "@/lib/validate";
import { completeTask } from "@/lib/leads/followups";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

/** The shopkeeper ticks a task: called the customer, or replied by hand. */
export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const shop = await requireShopApi(req);
    const ok = await completeTask(shop.id, uuidSchema.parse((await ctx.params).id), new Date());
    if (!ok) throw new HttpError(404, "This task is already done.");
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
