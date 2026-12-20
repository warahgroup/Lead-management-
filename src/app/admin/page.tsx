import { AdminNav } from "@/components/admin/AdminNav";
import { AdminHome, type AdminShopRow, type AlertRow } from "@/components/admin/AdminHome";
import { requireAdminPage } from "@/lib/auth";
import { config } from "@/lib/config";
import { istDate, istMonthStart } from "@/lib/hours";
import { getSettings, listShops } from "@/lib/repo";
import { leadCounts, openAlerts, shopTotals } from "@/lib/stats";
import { MARKUP } from "@/lib/billing";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  await requireAdminPage();
  const now = new Date();
  const [shops, totals, alerts, settings, leads] = await Promise.all([
    listShops(),
    shopTotals(istDate(now), istMonthStart(now)),
    openAlerts(),
    getSettings(),
    leadCounts(),
  ]);
  const rows: AdminShopRow[] = shops.map((s) => {
    const t = totals.get(s.id);
    const costInr = Math.round((t?.cost_usd_month ?? 0) * settings.usdToInr * 100) / 100;
    return {
      id: s.id,
      name: s.name,
      loginId: s.login_id,
      approved: s.status === "approved",
      botEnabled: s.bot_enabled,
      connected: Boolean(s.phone_number_id && s.access_token_enc),
      displayPhone: s.display_phone,
      igConnected: Boolean(s.ig_user_id && s.ig_token_enc),
      openLeads: leads.get(s.id)?.open ?? 0,
      quality: s.quality_rating,
      repliesToday: t?.replies_today ?? 0,
      repliesMonth: t?.replies_month ?? 0,
      tokensMonth: Number(t?.tokens_month ?? 0),
      costInrMonth: costInr,
      chargeInrMonth: Math.round(costInr * (1 + MARKUP) * 100) / 100,
      customers: t?.customers ?? 0,
    };
  });
  const alertRows: AlertRow[] = alerts.map((a) => ({
    id: a.id,
    shopId: a.shop_id,
    shopName: a.shop_name,
    message: a.message,
    createdAt: new Date(a.created_at).toISOString(),
  }));
  return (
    <main className="page">
      <AdminNav active="shops" />
      <AdminHome shops={rows} alerts={alertRows} live={!config.useMockWhatsapp} loginUrl={`${config.appUrl.replace(/\/$/, "")}/login`} />
    </main>
  );
}
