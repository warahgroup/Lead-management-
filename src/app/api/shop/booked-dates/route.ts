import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireShopApi } from "@/lib/http";
import { addBookedDate, bookedDates, removeBookedDate } from "@/lib/leads/repo";
import { daysBetween } from "@/lib/leads/dates";
import { istDate } from "@/lib/hours";

export const runtime = "nodejs";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

export async function POST(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const body = await readJson(req, z.object({ day, note: z.string().trim().max(80).default("") }));
    const ahead = daysBetween(istDate(new Date()), body.day);
    if (ahead < 0) throw new HttpError(400, "That date has passed.");
    if (ahead > 730) throw new HttpError(400, "Pick a date within 2 years.");
    if ((await bookedDates(shop.id)).length >= 500) throw new HttpError(400, "Too many booked dates. Remove old ones first.");
    await addBookedDate(shop.id, body.day, body.note);
    return json({ dates: await bookedDates(shop.id) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    const body = await readJson(req, z.object({ day }));
    await removeBookedDate(shop.id, body.day);
    return json({ dates: await bookedDates(shop.id) });
  } catch (err) {
    return errorResponse(err);
  }
}
