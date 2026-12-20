// Sample leads for the demo shop, so the screens have something to show.
// Used by `npm run demo:leads` and by the public demo when its database starts empty.
import crypto from "node:crypto";
import type { Db } from "./index";
import { DEMO } from "./seed";
import { encrypt } from "../crypto";

export async function seedSampleLeads(db: Db, now = new Date()): Promise<void> {
  const { handleInbound, handleInstagramInbound } = await import("../bot/engine");
  const { addBookedDate, findOpenLead, setStage } = await import("../leads/repo");
  const { findCustomer } = await import("../repo");
  const { istAt, runFollowUps } = await import("../leads/followups");
  const { addDays } = await import("../leads/dates");
  const { istDate } = await import("../hours");

  const shop = (await db.query<{ id: string }>("select id from shops where login_id = $1", [DEMO.shop.loginId])).rows[0];
  if (!shop) return;
  await db.query(
    `update shops set category = 'Flower decoration', ig_user_id = coalesce(ig_user_id, 'demo-ig-shop'), ig_username = coalesce(ig_username, 'murugan_flowers'),
       ig_token_enc = $2, ig_connected_at = coalesce(ig_connected_at, now()), last_app_activity_at = now(),
       lead_settings = $3 where id = $1`,
    [
      shop.id,
      encrypt("mock-ig-token"),
      JSON.stringify({
        packages: [
          { name: "Basic", price: 15000 },
          { name: "Medium", price: 25000 },
          { name: "Grand", price: 45000 },
        ],
        serviceArea: ["Thanjavur", "Kumbakonam", "Trichy"],
      }),
    ],
  );
  const today = istDate(now);
  await addBookedDate(shop.id, addDays(today, 40), "Raman wedding");
  await addBookedDate(shop.id, addDays(today, 55), "Temple festival");

  const d = (days: number, min: number) => istAt(addDays(today, days), min);
  const fmt = (days: number) => new Date(`${addDays(today, days)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const wa = (from: string, text: string, at: Date, name?: string) =>
    handleInbound({ phoneNumberId: DEMO.shopPhoneNumberId, from, wamid: `wamid.${crypto.randomUUID()}`, timestamp: at, kind: "text", text, profileName: name }, at);
  const ig = (from: string, text: string, at: Date) =>
    handleInstagramInbound({ igUserId: "demo-ig-shop", from, mid: `mid.${crypto.randomUUID()}`, timestamp: at, kind: "text", text }, at);

  // Hot: wedding, free date, hall in the service area.
  await wa("919876500001", "Hi anna, wedding stage decoration rate enna?", d(-1, 11 * 60), "Priya");
  await wa("919876500001", fmt(30), d(-1, 11 * 60 + 3));
  await wa("919876500001", "Sri Kalyana Mahal, Thanjavur", d(-1, 11 * 60 + 6));
  // Warm: reception, date given.
  await wa("919876500002", "Reception backdrop decoration price?", d(-2, 15 * 60), "Karthik");
  await wa("919876500002", fmt(75), d(-2, 15 * 60 + 5));
  // Their date is already booked.
  await wa("919876500003", `Need house warming decoration on ${fmt(40)}`, d(0, 10 * 60), "Lakshmi");
  // Cold: only asked a price.
  await wa("919876500004", "car decoration price?", d(-3, 12 * 60));
  // Instagram enquiry.
  await ig("17841400000000001", "Hi, birthday decoration for my daughter?", d(0, 9 * 60 + 30));
  await ig("17841400000000001", fmt(20), d(0, 9 * 60 + 35));
  // One won, one lost.
  await wa("919876500005", `Engagement decoration on ${fmt(25)} at Hotel Parisutham, Grand package`, d(-6, 11 * 60), "Divya");
  await wa("919876500006", "Temple function decoration in Chennai?", d(-8, 16 * 60), "Suresh");
  for (const [n, stage] of [["919876500005", "won"], ["919876500006", "lost"]] as const) {
    const c = await findCustomer(shop.id, n);
    const lead = c ? await findOpenLead(c.id) : null;
    if (lead) await setStage(lead, stage, d(-1, 18 * 60), stage === "won" ? { wonAmount: 52000 } : { lostReason: "Went elsewhere" });
  }
  // Demo only: whatever would already have gone out by now goes to the pretend outbox.
  await runFollowUps(now);
}
