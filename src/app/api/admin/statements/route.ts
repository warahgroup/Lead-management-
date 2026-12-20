import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, json, readJson, requireAdminApi } from "@/lib/http";
import { saveStatements } from "@/lib/billing";

export const runtime = "nodejs";

// Works out (or refreshes) the statements for one month.
export async function POST(req: NextRequest) {
  try {
    await requireAdminApi(req);
    const { month } = await readJson(req, z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }));
    const count = await saveStatements(`${month}-01`);
    return json({ ok: true, count });
  } catch (err) {
    return errorResponse(err);
  }
}
