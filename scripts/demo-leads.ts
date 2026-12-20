// Fills the demo shop with sample leads so the screens can be tried.
// Demo database only. Stop the dev server first (the built-in database allows one user).
import crypto from "node:crypto";
import { config } from "../src/lib/config";
import { createPglite, runMigrations, setDbForTests } from "../src/lib/db";
import { ensureSeed, DEMO } from "../src/lib/db/seed";
import { encrypt } from "../src/lib/crypto";
import { handleInbound, handleInstagramInbound } from "../src/lib/bot/engine";
import { addBookedDate, findOpenLead, setStage } from "../src/lib/leads/repo";
import { findCustomer } from "../src/lib/repo";
import { istAt, runFollowUps } from "../src/lib/leads/followups";
import { addDays } from "../src/lib/leads/dates";
import { istDate } from "../src/lib/hours";

async function main() {
  if (!config.demo || config.databaseUrl) throw new Error("demo:leads only runs on the demo database (no DATABASE_URL).");
  const db = await createPglite(config.pgliteDir);
  await runMigrations(db);
  await ensureSeed(db);
  setDbForTests(db);
  const shop = (await db.query<{ id: string }>("select id from shops where login_id = $1", [DEMO.shop.loginId])).rows[0];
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
  const today = istDate(new Date());
  await addBookedDate(shop.id, addDays(today, 40), "Raman wedding");
  await addBookedDate(shop.id, addDays(today, 55), "Temple festival");

  const d = (days: number, min: number) => istAt(addDays(today, days), min);
  const fmt = (days: number) => new Date(`${addDays(today, days)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const wa = (from: string, text: string, at: Date, name?: string) =>
    handleInbound({ phoneNumberId: DEMO.shopPhoneNumberId, from, wamid: `wamid.${crypto.randomUUID()}`, timestamp: at, kind: "text", text, profileName: name }, at);
  const ig = (from: string, text: string, at: Date) =>
    handleInstagramInbound({ igUserId: "demo-ig-shop", from, mid: `mid.${crypto.randomUUID()}`, timestamp: at, kind: "text", text }, at);

  // Hot: wedding, free date, hall, package.
  await wa("919876500001", "Hi anna, wedding stage decoration rate enna?", d(-1, 11 * 60), "Priya");
  await wa("919876500001", fmt(30), d(-1, 11 * 60 + 3));
  await wa("919876500001", "Sri Kalyana Mahal, Thanjavur", d(-1, 11 * 60 + 6));
  // Warm: reception, date given, no package yet.
  await wa("919876500002", "Reception backdrop decoration price?", d(-2, 15 * 60), "Karthik");
  await wa("919876500002", fmt(75), d(-2, 15 * 60 + 5));
  // Booked date.
  await wa("919876500003", `Need house warming decoration on ${fmt(40)}`, d(0, 10 * 60), "Lakshmi");
  // Cold: just asked a price.
  await wa("919876500004", "car decoration price?", d(-3, 12 * 60));
  // Instagram enquiry.
  await ig("17841400000000001", "Hi, birthday decoration for my daughter?", d(0, 9 * 60 + 30));
  await ig("17841400000000001", fmt(20), d(0, 9 * 60 + 35));
  // Won and lost.
  await wa("919876500005", `Engagement decoration on ${fmt(25)} at Hotel Parisutham, Grand package`, d(-6, 11 * 60), "Divya");
  await wa("919876500006", "Temple function decoration in Chennai?", d(-8, 16 * 60), "Suresh");

  for (const [n, stage] of [["919876500005", "won"], ["919876500006", "lost"]] as const) {
    const c = await findCustomer(shop.id, n);
    const lead = c ? await findOpenLead(c.id) : null;
    if (lead) await setStage(lead, stage, d(-1, 18 * 60), stage === "won" ? { wonAmount: 52000 } : { lostReason: "Went elsewhere" });
  }
  // Send (into the demo outbox) whatever would already have gone out by now.
  await runFollowUps(new Date());
  console.log("Sample leads added to the demo shop.");
  await db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
