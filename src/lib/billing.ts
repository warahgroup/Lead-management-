import { getDb } from "./db";
import { getSettings, listShops } from "./repo";
import { istMonthStart } from "./hours";

// Monthly usage statement per shop: (AI cost + alert cost + hosting share) x 1.2.
// A shop's first month (the month it connected WhatsApp) is free.
// No payment collection here: Raghul collects payment offline.

export const MARKUP = 0.2;

export interface StatementRow {
  shop_id: string;
  shop_name?: string;
  month: string;
  replies: number;
  input_tokens: number;
  output_tokens: number;
  llm_cost_inr: number;
  alert_cost_inr: number;
  hosting_share_inr: number;
  subtotal_inr: number;
  markup_inr: number;
  total_inr: number;
  free_month: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeStatement(input: {
  llmCostUsd: number;
  usdToInr: number;
  alertCostInr: number;
  replies: number;
  allReplies: number;
  hostingMonthlyInr: number;
  freeMonth: boolean;
}) {
  const llm = round2(input.llmCostUsd * input.usdToInr);
  const alerts = round2(input.alertCostInr);
  const hosting = input.allReplies > 0 ? round2((input.hostingMonthlyInr * input.replies) / input.allReplies) : 0;
  const subtotal = round2(llm + alerts + hosting);
  const markup = round2(subtotal * MARKUP);
  const total = input.freeMonth ? 0 : round2(subtotal + markup);
  return { llm, alerts, hosting, subtotal, markup, total };
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/** Usage so far for a month, without saving. month is YYYY-MM-01. */
export async function buildStatements(month: string): Promise<StatementRow[]> {
  const db = await getDb();
  const end = nextMonth(month);
  const settings = await getSettings();
  const usage = await db.query<{ shop_id: string; replies: number; input_tokens: string; output_tokens: string; cost_usd: string }>(
    `select shop_id, sum(replies)::int as replies, sum(input_tokens)::text as input_tokens,
            sum(output_tokens)::text as output_tokens, sum(cost_usd)::text as cost_usd
     from customer_day where day >= $1 and day < $2 group by shop_id`,
    [month, end],
  );
  const alerts = await db.query<{ shop_id: string; cost: string }>(
    `select shop_id, sum(cost_inr)::text as cost from shop_alerts
     where created_at >= ($1::date - interval '330 minutes') and created_at < ($2::date - interval '330 minutes')
     group by shop_id`,
    [month, end],
  );
  const byShop = new Map(usage.rows.map((r) => [r.shop_id, r]));
  const alertByShop = new Map(alerts.rows.map((r) => [r.shop_id, Number(r.cost)]));
  const allReplies = usage.rows.reduce((s, r) => s + Number(r.replies), 0);

  const shops = await listShops();
  const rows: StatementRow[] = [];
  for (const shop of shops) {
    const u = byShop.get(shop.id);
    const alertCost = alertByShop.get(shop.id) ?? 0;
    if (!u && !alertCost) continue;
    const connectedMonth = shop.connected_at ? istMonthStart(new Date(shop.connected_at)) : null;
    const freeMonth = connectedMonth === null || connectedMonth === month;
    const c = computeStatement({
      llmCostUsd: Number(u?.cost_usd ?? 0),
      usdToInr: settings.usdToInr,
      alertCostInr: alertCost,
      replies: Number(u?.replies ?? 0),
      allReplies,
      hostingMonthlyInr: settings.hostingMonthlyInr,
      freeMonth,
    });
    rows.push({
      shop_id: shop.id,
      shop_name: shop.name,
      month,
      replies: Number(u?.replies ?? 0),
      input_tokens: Number(u?.input_tokens ?? 0),
      output_tokens: Number(u?.output_tokens ?? 0),
      llm_cost_inr: c.llm,
      alert_cost_inr: c.alerts,
      hosting_share_inr: c.hosting,
      subtotal_inr: c.subtotal,
      markup_inr: c.markup,
      total_inr: c.total,
      free_month: freeMonth,
    });
  }
  return rows;
}

/** Saves (or refreshes) the statements for a finished month. */
export async function saveStatements(month: string): Promise<number> {
  const rows = await buildStatements(month);
  const db = await getDb();
  for (const r of rows) {
    await db.query(
      `insert into statements (shop_id, month, replies, input_tokens, output_tokens, llm_cost_inr, alert_cost_inr,
         hosting_share_inr, subtotal_inr, markup_inr, total_inr, free_month)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (shop_id, month) do update set replies = excluded.replies, input_tokens = excluded.input_tokens,
         output_tokens = excluded.output_tokens, llm_cost_inr = excluded.llm_cost_inr, alert_cost_inr = excluded.alert_cost_inr,
         hosting_share_inr = excluded.hosting_share_inr, subtotal_inr = excluded.subtotal_inr, markup_inr = excluded.markup_inr,
         total_inr = excluded.total_inr, free_month = excluded.free_month, created_at = now()`,
      [r.shop_id, r.month, r.replies, r.input_tokens, r.output_tokens, r.llm_cost_inr, r.alert_cost_inr, r.hosting_share_inr, r.subtotal_inr, r.markup_inr, r.total_inr, r.free_month],
    );
  }
  return rows.length;
}

export function previousMonth(now: Date): string {
  const cur = istMonthStart(now);
  const [y, m] = cur.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

export function statementsCsv(rows: StatementRow[]): string {
  const head = ["Shop", "Month", "AI replies", "Input tokens", "Output tokens", "AI cost (Rs)", "Alerts (Rs)", "Hosting share (Rs)", "Subtotal (Rs)", "20% (Rs)", "Total (Rs)", "First month free"];
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; // stop spreadsheet formulas
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = rows.map((r) =>
    [r.shop_name ?? r.shop_id, r.month.slice(0, 7), r.replies, r.input_tokens, r.output_tokens, r.llm_cost_inr, r.alert_cost_inr, r.hosting_share_inr, r.subtotal_inr, r.markup_inr, r.total_inr, r.free_month ? "yes" : "no"]
      .map(esc)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n");
}
