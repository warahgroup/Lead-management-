import type { Db } from "./index";
import { config } from "../config";
import { encrypt, hashPassword } from "../crypto";
import { defaultBusinessHours } from "../hours";

/** Demo logins. Used only in demo mode (no DATABASE_URL), never in production data. */
export const DEMO = {
  admin: { loginId: "admin", password: "demo-admin-2026" },
  shop: { loginId: "demo-shop", password: "demo-shop-2026" },
  shopPhoneNumberId: "demo-phone-number-id",
  // Fixed ids, so a demo login made on one server copy still works on another.
  adminId: "00000000-0000-4000-8000-00000000a001",
  shopId: "00000000-0000-4000-8000-00000000b001",
};

export const DEMO_MASTER_PROMPT = `Shop: Sri Murugan Flower Decorations, Thanjavur.
We do wedding stage decoration, reception backdrops, car decoration, mandapam entrance arches and temple function decorations with fresh flowers.
Prices: car decoration from Rs 2,500. Wedding stage from Rs 25,000. Reception backdrop from Rs 15,000. Entrance arch from Rs 8,000.
Booking: pay 30% advance to confirm the date. Balance on the function day.
Area: Thanjavur, Kumbakonam, Trichy and nearby. Outside these areas, travel cost is extra.
Timings: 9 AM to 9 PM every day. Sunday open till 2 PM.
Contact the owner Murugan for custom designs.`;

export async function ensureSeed(db: Db): Promise<void> {
  const admins = await db.query<{ n: number }>("select count(*)::int as n from admins");
  const hasAdmin = (admins.rows[0]?.n ?? 0) > 0;

  if (!hasAdmin && config.adminLoginId && config.adminPassword) {
    await db.query("insert into admins (login_id, password_hash) values ($1, $2) on conflict do nothing", [
      config.adminLoginId.toLowerCase(),
      await hashPassword(config.adminPassword),
    ]);
  }

  if (!config.demo) return;

  if (!hasAdmin && !config.adminLoginId) {
    await db.query("insert into admins (id, login_id, password_hash) values ($1, $2, $3) on conflict do nothing", [
      DEMO.adminId,
      DEMO.admin.loginId,
      await hashPassword(DEMO.admin.password),
    ]);
  }

  const shop = await db.query("select id from shops where login_id = $1", [DEMO.shop.loginId]);
  if (shop.rows.length === 0) {
    await db.query(
      `insert into shops (id, name, login_id, password_hash, must_change_password, status, bot_enabled, owner_phone,
         master_prompt, qa, daily_limit, business_hours, waba_id, phone_number_id, display_phone, access_token_enc, connected_at, approved_at)
       values ($10, $1, $2, $3, false, 'approved', true, $4, $5, $6, 25, $7, 'demo-waba', $8, '+91 90000 00000', $9, now(), now())`,
      [
        "Sri Murugan Flower Decorations",
        DEMO.shop.loginId,
        await hashPassword(DEMO.shop.password),
        "919000000001",
        DEMO_MASTER_PROMPT,
        JSON.stringify([
          { q: "Do you do birthday decoration?", a: "Yes, birthday decoration starts from Rs 5,000." },
          { q: "Do you use artificial flowers?", a: "No, we use only fresh flowers." },
        ]),
        JSON.stringify(defaultBusinessHours()),
        DEMO.shopPhoneNumberId,
        encrypt("mock-token"),
        DEMO.shopId,
      ],
    );
  }
}
