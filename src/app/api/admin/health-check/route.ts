import type { NextRequest } from "next/server";
import { errorResponse, json, rateLimit, requireAdminApi } from "@/lib/http";
import { healthCheck } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const s = await requireAdminApi(req);
    rateLimit(`health:${s.sub}`, 6, 60 * 60 * 1000);
    const alerts = await healthCheck();
    return json({ ok: true, alerts });
  } catch (err) {
    return errorResponse(err);
  }
}
