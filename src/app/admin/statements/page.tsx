import { AdminNav } from "@/components/admin/AdminNav";
import { StatementsView, type StatementView } from "@/components/admin/StatementsView";
import { requireAdminPage } from "@/lib/auth";
import { buildStatements } from "@/lib/billing";
import { getDb } from "@/lib/db";
import { istMonthStart } from "@/lib/hours";

export const dynamic = "force-dynamic";

export default async function StatementsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireAdminPage();
  const { month: q } = await searchParams;
  const month = q && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : istMonthStart(new Date()).slice(0, 7);
  const rows = await buildStatements(`${month}-01`);
  const db = await getDb();
  const saved = await db.query<{ at: Date | null }>("select max(created_at) as at from statements where month = $1::date", [`${month}-01`]);
  const view: StatementView[] = rows.map((r) => ({
    shopId: r.shop_id,
    shopName: r.shop_name ?? "",
    replies: r.replies,
    tokens: Number(r.input_tokens) + Number(r.output_tokens),
    llm: r.llm_cost_inr,
    alerts: r.alert_cost_inr,
    hosting: r.hosting_share_inr,
    subtotal: r.subtotal_inr,
    markup: r.markup_inr,
    total: r.total_inr,
    free: r.free_month,
  }));
  const at = saved.rows[0]?.at;
  return (
    <main className="page">
      <AdminNav active="statements" />
      <StatementsView month={month} rows={view} savedAt={at ? new Date(at).toISOString() : null} />
    </main>
  );
}
