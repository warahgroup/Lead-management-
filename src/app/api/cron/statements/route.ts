import type { NextRequest } from "next/server";
import { errorResponse, json, requireCron } from "@/lib/http";
import { monthlyStatements } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  try {
    requireCron(req);
    const count = await monthlyStatements();
    return json({ ok: true, count });
  } catch (err) {
    return errorResponse(err);
  }
}
