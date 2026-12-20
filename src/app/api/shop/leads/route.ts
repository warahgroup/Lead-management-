import type { NextRequest } from "next/server";
import { errorResponse, json, requireShopApi } from "@/lib/http";
import { listLeads } from "@/lib/leads/repo";
import { toLeadView } from "@/lib/leads/view";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const now = new Date();
    return json({ leads: (await listLeads(shop.id)).map((l) => toLeadView(l, now)) });
  } catch (err) {
    return errorResponse(err);
  }
}
