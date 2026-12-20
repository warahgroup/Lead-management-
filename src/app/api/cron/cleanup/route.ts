import type { NextRequest } from "next/server";
import { errorResponse, json, requireCron } from "@/lib/http";
import { cleanup } from "@/lib/jobs";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    requireCron(req);
    await cleanup();
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
