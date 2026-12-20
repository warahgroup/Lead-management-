import { ShopDashboard } from "@/components/shop/ShopDashboard";
import type { FileInfo, ShopView, UsageRow } from "@/components/types";
import { requireShopPage } from "@/lib/auth";
import { config } from "@/lib/config";
import { istDate, istMonthStart } from "@/lib/hours";
import { listFiles } from "@/lib/repo";
import { customerUsage } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function ShopPage() {
  const shop = await requireShopPage();
  const now = new Date();
  const [files, usage] = await Promise.all([listFiles(shop.id), customerUsage(shop.id, istDate(now), istMonthStart(now))]);

  const view: ShopView = {
    id: shop.id,
    name: shop.name,
    loginId: shop.login_id,
    approved: shop.status === "approved",
    botEnabled: shop.bot_enabled,
    connected: Boolean(shop.phone_number_id && shop.access_token_enc),
    displayPhone: shop.display_phone,
    ownerPhone: shop.owner_phone,
    masterPrompt: shop.master_prompt,
    qa: shop.qa,
    hours: shop.business_hours,
    dailyLimit: shop.daily_limit,
    quality: shop.quality_rating,
    messagingLimit: shop.messaging_limit,
  };
  const fileInfo: FileInfo[] = files.map((f) => ({ id: f.id, kind: f.kind, name: f.file_name, size: f.size_bytes, hasText: Boolean(f.text_content) }));
  const rows: UsageRow[] = usage.map((u) => ({
    number: u.wa_number,
    repliesToday: u.replies_today,
    repliesMonth: u.replies_month,
    tokensMonth: Number(u.tokens_month),
    handoffsMonth: u.handoffs_month,
    lastSeen: new Date(u.last_seen).toISOString(),
    optedOut: u.opted_out,
  }));
  const real = rows.filter((r) => r.number !== "test-chat");
  const totals = {
    today: real.reduce((s, r) => s + r.repliesToday, 0),
    month: real.reduce((s, r) => s + r.repliesMonth, 0),
    customers: real.length,
    handoffsMonth: real.reduce((s, r) => s + r.handoffsMonth, 0),
  };

  return (
    <ShopDashboard
      shop={view}
      files={fileInfo}
      usage={rows}
      totals={totals}
      demo={config.useMockWhatsapp}
      meta={{ appId: config.metaAppId ?? null, configId: config.metaConfigId ?? null, graphVersion: config.graphVersion }}
    />
  );
}
