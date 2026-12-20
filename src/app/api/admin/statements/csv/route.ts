import type { NextRequest } from "next/server";
import { errorResponse, HttpError, requireAdminApi } from "@/lib/http";
import { buildStatements, statementsCsv } from "@/lib/billing";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  try {
    await requireAdminApi(req);
    const month = req.nextUrl.searchParams.get("month") ?? "";
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, "Pick a month");
    const csv = statementsCsv(await buildStatements(`${month}-01`));
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="statements-${month}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
