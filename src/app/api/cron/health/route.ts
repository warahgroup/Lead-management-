import type { NextRequest } from "next/server";
import { errorResponse, json, requireCron } from "@/lib/http";
import { appActivityReminders, cleanup, healthCheck, refreshInstagramTokens } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  try {
    requireCron(req);
    const alerts = await healthCheck();
    const reminders = await appActivityReminders();
    const igRefreshed = await refreshInstagramTokens();
    await cleanup();
    return json({ ok: true, alerts, reminders, igRefreshed });
  } catch (err) {
    return errorResponse(err);
  }
}
