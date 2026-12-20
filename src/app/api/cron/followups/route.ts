import type { NextRequest } from "next/server";
import { errorResponse, json, requireCron } from "@/lib/http";
import { followUps } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  try {
    requireCron(req);
    const report = await followUps();
    return json({ ok: true, ...report });
  } catch (err) {
    return errorResponse(err);
  }
}
