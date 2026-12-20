import type { NextRequest } from "next/server";
import { errorResponse, json, requireShopApi } from "@/lib/http";
import { shopFollowUps } from "@/lib/leads/followups";
import { toFollowUpView } from "@/lib/leads/view";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const now = new Date();
    return json({ followUps: (await shopFollowUps(shop.id, now)).map((f) => toFollowUpView(f, now)) });
  } catch (err) {
    return errorResponse(err);
  }
}
