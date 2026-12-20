import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, rateLimit, readJson, requireShopApi } from "@/lib/http";
import { config } from "@/lib/config";
import { getDb } from "@/lib/db";
import { encrypt, randomPin } from "@/lib/crypto";
import { getWhatsApp } from "@/lib/whatsapp";
import { addAdminAlert } from "@/lib/repo";

export const runtime = "nodejs";
export const maxDuration = 60;

const schema = z.object({
  code: z.string().min(1).max(2000),
  wabaId: z.string().regex(/^\d{5,30}$/),
  phoneNumberId: z.string().regex(/^\d{5,30}$/),
  displayPhone: z.string().max(30).optional(),
});

// After Meta's Embedded Signup pop-up finishes, the page sends the code here.
export async function POST(req: NextRequest) {
  try {
    const shop = await requireShopApi(req);
    rateLimit(`connect:${shop.id}`, 10, 60 * 60 * 1000);
    if (shop.status !== "approved") throw new HttpError(403, "Your shop is waiting for approval.");
    const db = await getDb();

    if (config.useMockWhatsapp) {
      // Demo: pretend the connection worked.
      const pnid = `demo-${shop.id.slice(0, 8)}`;
      await db.query(
        `update shops set waba_id = 'demo-waba', phone_number_id = $2, display_phone = coalesce(display_phone, 'Demo number'),
           access_token_enc = $3, connected_at = coalesce(connected_at, now()), bot_enabled = true where id = $1`,
        [shop.id, pnid, encrypt("mock-token")],
      );
      return json({ ok: true, demo: true });
    }

    const body = await readJson(req, schema);
    const taken = await db.query("select id from shops where phone_number_id = $1 and id <> $2", [body.phoneNumberId, shop.id]);
    if (taken.rows.length) throw new HttpError(409, "This WhatsApp number is already connected to another shop.");

    const wa = getWhatsApp();
    const token = await wa.exchangeCode(body.code);
    await wa.subscribeApp(body.wabaId, token);

    const pin = randomPin();
    if (config.registerOnConnect) {
      // Meta's post-signup step. If Meta says no (some app-connected numbers
      // don't need it), the connection still works; admin sees a note.
      await wa.registerNumber(body.phoneNumberId, token, pin).catch((e: Error) =>
        addAdminAlert(shop.id, "register_skipped", `${shop.name}: number register step returned "${e.message.slice(0, 150)}"`),
      );
    }
    await wa.startHistorySync(body.phoneNumberId, token).catch((e: Error) =>
      addAdminAlert(shop.id, "sync_failed", `${shop.name}: chat history sync didn't start ("${e.message.slice(0, 150)}"). Start it within 24 hours.`),
    );

    let displayPhone = body.displayPhone ?? null;
    try {
      const h = await wa.getPhoneHealth({ phoneNumberId: body.phoneNumberId, token });
      await db.query("update shops set quality_rating = $2, messaging_limit = $3, health_checked_at = now() where id = $1", [
        shop.id,
        h.qualityRating,
        h.messagingLimit,
      ]);
    } catch {
      /* health is checked again daily */
    }
    if (displayPhone) displayPhone = displayPhone.replace(/[^\d+ ]/g, "");

    await db.query(
      `update shops set waba_id = $2, phone_number_id = $3, display_phone = coalesce($4, display_phone),
         access_token_enc = $5, registration_pin_enc = $6, connected_at = coalesce(connected_at, now()), bot_enabled = true
       where id = $1`,
      [shop.id, body.wabaId, body.phoneNumberId, displayPhone, encrypt(token), encrypt(pin)],
    );
    await addAdminAlert(shop.id, "connected", `${shop.name} connected WhatsApp.`);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
