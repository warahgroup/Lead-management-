import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, HttpError, json, readJson, requireShopApi } from "@/lib/http";
import { uuidSchema } from "@/lib/validate";
import { deleteLead, editLeadFields, getLead, getLeadForShop, LOST_REASONS, saveLead, setStage } from "@/lib/leads/repo";
import { leadFollowUps, planFollowUps } from "@/lib/leads/followups";
import { scoreLead } from "@/lib/leads/qualify";
import { toLeadView, toFollowUpView } from "@/lib/leads/view";
import { getShop, recordShopEvent } from "@/lib/repo";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
const text = (max: number) => z.string().trim().max(max).transform((v) => (v === "" ? null : v));

const schema = z.object({
  stage: z.enum(["new", "qualified", "quoted", "won", "lost"]).optional(),
  wonAmount: z.number().min(0).max(100_000_000).nullable().optional(),
  lostReason: z.enum(LOST_REASONS).optional(),
  fields: z
    .object({
      name: text(40).optional(),
      eventType: text(40).optional(),
      eventDate: isoDate.nullable().optional(),
      place: text(80).optional(),
      package: text(40).optional(),
    })
    .optional(),
});

export async function GET(req: NextRequest, ctx: Ctx) {
  try {
    const shop = await requireShopApi(req);
    const lead = await getLeadForShop(shop.id, uuidSchema.parse((await ctx.params).id));
    if (!lead) throw new HttpError(404, "This lead was deleted.");
    const now = new Date();
    return json({ lead: toLeadView(lead, now), followUps: (await leadFollowUps(lead.id)).map((f) => toFollowUpView(f, now)) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  try {
    const session = await requireShopApi(req);
    const id = uuidSchema.parse((await ctx.params).id);
    const body = await readJson(req, schema);
    let lead = await getLeadForShop(session.id, id);
    if (!lead) throw new HttpError(404, "This lead was deleted.");
    const now = new Date();
    if (body.fields) {
      await editLeadFields(lead, body.fields, now);
      lead = (await getLead(id))!;
      // Re-score with the corrected details.
      const shop = (await getShop(session.id))!;
      const sc = scoreLead(lead.state, shop.lead_settings, now);
      await saveLead(lead, { state: lead.state, reasons: sc.reasons, score: sc.score, temperature: sc.temperature, stage: lead.stage }, now);
      lead = (await getLead(id))!;
    }
    if (body.stage && body.stage !== lead.stage) {
      await setStage(lead, body.stage, now, { wonAmount: body.wonAmount ?? null, lostReason: body.lostReason ?? null });
      if (body.stage === "won" || body.stage === "lost") await recordShopEvent(session.id, `lead_${body.stage}`, now);
      lead = (await getLead(id))!;
      if (body.stage !== "won" && body.stage !== "lost") {
        const shop = (await getShop(session.id))!;
        await planFollowUps(shop, lead, now);
      }
    }
    return json({ lead: toLeadView(lead, now) });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  try {
    const shop = await requireShopApi(req);
    const lead = await getLeadForShop(shop.id, uuidSchema.parse((await ctx.params).id));
    if (!lead) throw new HttpError(404, "This lead was already deleted.");
    await deleteLead(lead);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
