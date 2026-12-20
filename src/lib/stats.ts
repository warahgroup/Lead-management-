import { getDb } from "./db";

// Usage numbers for the dashboards. Counts only; no message text exists to show.

export interface CustomerUsage {
  wa_number: string;
  replies_today: number;
  replies_month: number;
  tokens_month: number;
  handoffs_month: number;
  cost_usd_month: number;
  last_seen: Date;
  opted_out: boolean;
}

export async function customerUsage(shopId: string, today: string, monthStart: string): Promise<CustomerUsage[]> {
  const db = await getDb();
  const r = await db.query<CustomerUsage>(
    `select c.wa_number, c.last_seen, c.opted_out,
       coalesce(sum(d.replies) filter (where d.day = $2::date), 0)::int as replies_today,
       coalesce(sum(d.replies), 0)::int as replies_month,
       coalesce(sum(d.input_tokens + d.output_tokens), 0)::float8 as tokens_month,
       coalesce(sum(d.handoffs), 0)::int as handoffs_month,
       coalesce(sum(d.cost_usd), 0)::float8 as cost_usd_month
     from customers c
     left join customer_day d on d.customer_id = c.id and d.day >= $3::date
     where c.shop_id = $1
     group by c.id
     order by c.last_seen desc
     limit 500`,
    [shopId, today, monthStart],
  );
  return r.rows;
}

export interface ShopTotals {
  shop_id: string;
  replies_today: number;
  replies_month: number;
  tokens_month: number;
  cost_usd_month: number;
  customers: number;
}

export async function shopTotals(today: string, monthStart: string): Promise<Map<string, ShopTotals>> {
  const db = await getDb();
  const r = await db.query<ShopTotals>(
    `select s.id as shop_id,
       coalesce((select sum(replies) from customer_day d where d.shop_id = s.id and d.day = $1::date), 0)::int as replies_today,
       coalesce((select sum(replies) from customer_day d where d.shop_id = s.id and d.day >= $2::date), 0)::int as replies_month,
       coalesce((select sum(input_tokens + output_tokens) from customer_day d where d.shop_id = s.id and d.day >= $2::date), 0)::float8 as tokens_month,
       coalesce((select sum(cost_usd) from customer_day d where d.shop_id = s.id and d.day >= $2::date), 0)::float8 as cost_usd_month,
       (select count(*) from customers c where c.shop_id = s.id and c.wa_number <> 'test-chat')::int as customers
     from shops s`,
    [today, monthStart],
  );
  return new Map(r.rows.map((x) => [x.shop_id, x]));
}

export interface AdminAlert {
  id: string;
  shop_id: string | null;
  shop_name: string | null;
  kind: string;
  message: string;
  created_at: Date;
}

export async function openAlerts(shopId?: string): Promise<AdminAlert[]> {
  const db = await getDb();
  const r = await db.query<AdminAlert>(
    `select a.id, a.shop_id, s.name as shop_name, a.kind, a.message, a.created_at
     from admin_alerts a left join shops s on s.id = a.shop_id
     where not a.resolved and ($1::uuid is null or a.shop_id = $1::uuid)
     order by a.created_at desc limit 50`,
    [shopId ?? null],
  );
  return r.rows;
}

/** Counts per shop and kind from shop_events since a moment (opt-outs, "not now", templates...). */
export async function eventCounts(since: Date): Promise<Map<string, Record<string, number>>> {
  const db = await getDb();
  const r = await db.query<{ shop_id: string; kind: string; n: number }>(
    "select shop_id, kind, count(*)::int as n from shop_events where created_at >= $1 group by shop_id, kind",
    [since],
  );
  const out = new Map<string, Record<string, number>>();
  for (const row of r.rows) {
    const m = out.get(row.shop_id) ?? {};
    m[row.kind] = row.n;
    out.set(row.shop_id, m);
  }
  return out;
}

/** Open lead counts per shop. */
export async function leadCounts(): Promise<Map<string, { open: number; hot: number }>> {
  const db = await getDb();
  const r = await db.query<{ shop_id: string; open: number; hot: number }>(
    `select shop_id, count(*)::int as open, count(*) filter (where temperature = 'hot')::int as hot
     from leads where stage in ('new', 'qualified', 'quoted') group by shop_id`,
  );
  return new Map(r.rows.map((x) => [x.shop_id, { open: x.open, hot: x.hot }]));
}
