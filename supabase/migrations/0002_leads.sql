-- Lead management: lead cards, follow-ups, booked dates, Instagram accounts,
-- per-shop lead settings and the admin health panel.
-- Raw chats are still never stored. A lead keeps only the card fields and a
-- short summary, encrypted, and is deleted 90 days after it is lost or goes cold.

alter table shops add column if not exists category text not null default '';
alter table shops add column if not exists lead_settings jsonb not null default '{}'::jsonb;
alter table shops add column if not exists followups_paused_until timestamptz;
alter table shops add column if not exists followups_paused_reason text;
alter table shops add column if not exists template_quality jsonb not null default '{}'::jsonb;
alter table shops add column if not exists last_app_activity_at timestamptz;
alter table shops add column if not exists app_reminder_sent_at timestamptz;
-- Instagram professional account, connected with Instagram business login.
alter table shops add column if not exists ig_user_id text unique;
alter table shops add column if not exists ig_username text;
alter table shops add column if not exists ig_token_enc text;
alter table shops add column if not exists ig_token_refreshed_at timestamptz;
alter table shops add column if not exists ig_connected_at timestamptz;

-- A customer is one person on one channel. Instagram customers are stored as
-- 'ig:<instagram-scoped id>' in wa_number. contact_group links the same person
-- on two channels (merged by the shopkeeper), so STOP stops every channel.
alter table customers add column if not exists channel text not null default 'whatsapp';
alter table customers add column if not exists contact_group uuid;
alter table customers add column if not exists notice_sent_at timestamptz;
alter table customers add column if not exists followups_stopped boolean not null default false;
create index if not exists customers_group_idx on customers(contact_group);

create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  customer_id uuid not null references customers(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'instagram')),
  -- Name, place, package, budget, summary, score reasons: encrypted JSON.
  details_enc text,
  event_type text,
  event_date date,
  date_status text not null default 'unknown' check (date_status in ('unknown', 'free', 'booked', 'rush', 'invalid')),
  decide_by date,
  score integer not null default 0,
  temperature text not null default 'cold' check (temperature in ('hot', 'warm', 'cold')),
  stage text not null default 'new' check (stage in ('new', 'qualified', 'quoted', 'won', 'lost')),
  lang text not null default 'en',
  last_asked text,
  asked jsonb not null default '{}'::jsonb,
  signals jsonb not null default '{}'::jsonb,
  hot_alert_at timestamptz,
  rush_alert_at timestamptz,
  wants_call boolean not null default false,
  won_amount numeric(14, 2),
  lost_reason text,
  last_inbound_at timestamptz,
  last_bot_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz,
  delete_after timestamptz
);
create index if not exists leads_shop_idx on leads(shop_id, stage, temperature, updated_at desc);
create index if not exists leads_customer_idx on leads(customer_id, created_at desc);
create index if not exists leads_delete_idx on leads(delete_after);

-- One row per planned follow-up. kind: nudge (free text inside 24 hours),
-- template (WhatsApp marketing template), task (the shopkeeper replies or calls by hand).
create table if not exists follow_ups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  shop_id uuid not null references shops(id) on delete cascade,
  channel text not null,
  kind text not null check (kind in ('nudge', 'template', 'task')),
  step integer not null default 0,
  template_name text,
  note text,
  due_at timestamptz not null,
  expires_at timestamptz,
  status text not null default 'planned' check (status in ('planned', 'sent', 'done', 'skipped', 'cancelled', 'failed', 'expired')),
  attempts integer not null default 0,
  reason text,
  error_code text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists follow_ups_due_idx on follow_ups(status, due_at);
create index if not exists follow_ups_lead_idx on follow_ups(lead_id, status);
create index if not exists follow_ups_shop_idx on follow_ups(shop_id, status, due_at);

create table if not exists booked_dates (
  shop_id uuid not null references shops(id) on delete cascade,
  day date not null,
  note text not null default '',
  primary key (shop_id, day)
);

-- Counts for the admin health panel (no message text).
create table if not exists shop_events (
  id bigserial primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index if not exists shop_events_idx on shop_events(shop_id, kind, created_at);

alter table leads enable row level security;
alter table follow_ups enable row level security;
alter table booked_dates enable row level security;
alter table shop_events enable row level security;
