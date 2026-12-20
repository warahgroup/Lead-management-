import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminNav } from "@/components/admin/AdminNav";
import { AdminShop, type AdminShopDetail } from "@/components/admin/AdminShop";
import type { UsageRow } from "@/components/types";
import { requireAdminPage } from "@/lib/auth";
import { config } from "@/lib/config";
import { istDate, istMonthStart } from "@/lib/hours";
import { getShop, listFiles } from "@/lib/repo";
import { customerUsage, leadCounts } from "@/lib/stats";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function AdminShopPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const shop = await getShop(id);
  if (!shop) notFound();
  const now = new Date();
  const [files, usage, leads] = await Promise.all([listFiles(shop.id), customerUsage(shop.id, istDate(now), istMonthStart(now)), leadCounts()]);

  const detail: AdminShopDetail = {
    id: shop.id,
    name: shop.name,
    loginId: shop.login_id,
    approved: shop.status === "approved",
    botEnabled: shop.bot_enabled,
    connected: Boolean(shop.phone_number_id && shop.access_token_enc),
    displayPhone: shop.display_phone,
    wabaId: shop.waba_id,
    ownerPhone: shop.owner_phone,
    dailyLimit: shop.daily_limit,
    masterPrompt: shop.master_prompt,
    qaCount: shop.qa.length,
    brochures: files.filter((f) => f.kind === "brochure").length,
    samples: files.filter((f) => f.kind === "sample").length,
    quality: shop.quality_rating,
    messagingLimit: shop.messaging_limit,
    createdAt: new Date(shop.created_at).toISOString(),
    connectedAt: shop.connected_at ? new Date(shop.connected_at).toISOString() : null,
    category: shop.category,
    igUsername: shop.ig_username,
    igConnected: Boolean(shop.ig_user_id && shop.ig_token_enc),
    followUpsPaused:
      shop.followups_paused_until && new Date(shop.followups_paused_until) > now
        ? { until: new Date(shop.followups_paused_until).toISOString(), reason: shop.followups_paused_reason ?? "" }
        : null,
    templateQuality: shop.template_quality,
    openLeads: leads.get(shop.id)?.open ?? 0,
    hotLeads: leads.get(shop.id)?.hot ?? 0,
  };
  const rows: UsageRow[] = usage.map((u) => ({
    number: u.wa_number,
    repliesToday: u.replies_today,
    repliesMonth: u.replies_month,
    tokensMonth: Number(u.tokens_month),
    handoffsMonth: u.handoffs_month,
    lastSeen: new Date(u.last_seen).toISOString(),
    optedOut: u.opted_out,
  }));

  return (
    <main className="page">
      <AdminNav active="shops" />
      <p className="small" style={{ marginTop: -4 }}><Link href="/admin">← All shops</Link></p>
      <AdminShop shop={detail} usage={rows} demo={config.useMockWhatsapp} />
    </main>
  );
}
