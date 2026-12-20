import type { NextRequest } from "next/server";
import { errorResponse, json, requireCron } from "@/lib/http";
import { eveningSummary } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  try {
    requireCron(req);
    const sent = await eveningSummary();
    return json({ ok: true, sent });
  } catch (err) {
    return errorResponse(err);
  }
}
