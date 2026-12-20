import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, json, readJson, requireAdminApi } from "@/lib/http";
import { saveSettings } from "@/lib/repo";
import { PRICES } from "@/lib/llm";

export const runtime = "nodejs";

const schema = z.object({
  model: z.string().refine((m) => m in PRICES, "Pick a model from the list."),
  leadModel: z.string().refine((m) => m in PRICES, "Pick a model from the list."),
  usdToInr: z.number().min(1).max(500),
  hostingMonthlyInr: z.number().min(0).max(10_000_000),
  templateCostInr: z.number().min(0).max(100),
});

export async function PUT(req: NextRequest) {
  try {
    await requireAdminApi(req);
    await saveSettings(await readJson(req, schema));
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
