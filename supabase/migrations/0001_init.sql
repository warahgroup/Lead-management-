-- WhatsApp automation: initial schema.
-- The app talks to Postgres with the server-side connection only.
-- Row level security is switched on for every table with no policies, so the
-- public Supabase API (anon and authenticated keys) can read or write nothing.
-- Per-shop isolation is enforced in the server: every shop query is scoped by
-- the signed-in shop's id.

create table if not exists admins (
  id uuid primary key default gen_random_uuid(),
  login_id text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  login_id text not null unique,
  password_hash text not null,
  must_change_password boolean not null default true,
  session_version integer not null default 1,
  status text not null default 'pending' check (status in ('pending', 'approved')),
  bot_enabled boolean not null default false,
  owner_phone text,
  master_prompt text not null default '',
  qa jsonb not null default '[]'::jsonb,
  daily_limit integer not null default 25 check (daily_limit between 1 and 200),
  business_hours jsonb not null default '{}'::jsonb,
  waba_id text,
  phone_number_id text unique,
  display_phone text,
  access_token_enc text,
  registration_pin_enc text,
  connected_at timestamptz,
  quality_rating text,
  messaging_limit text,
  health_checked_at timestamptz,
  created_at timestamptz not null default now(),
  approved_at timestamptz
);

create table if not exists shop_files (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null check (kind in ('brochure', 'sample')),
  file_name text not null,
  mime text not null,
  size_bytes integer not null,
  storage_path text not null,
  text_content text,
  position integer not null default 0,
  meta_media_id text,
  meta_media_uploaded_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shop_files_shop_idx on shop_files(shop_id, kind, position);

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  wa_number text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  opted_out boolean not null default false,
  opted_out_at timestamptz,
  unique (shop_id, wa_number)
);

-- Usage per customer per day (India date). No message text.
create table if not exists customer_day (
  customer_id uuid not null references customers(id) on delete cascade,
  shop_id uuid not null references shops(id) on delete cascade,
  day date not null,
  replies integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  cost_usd numeric(14, 6) not null default 0,
  handoffs integer not null default 0,
  limit_notice_sent boolean not null default false,
  primary key (customer_id, day)
);
create index if not exists customer_day_shop_idx on customer_day(shop_id, day);

-- Short memory per chat: encrypted, deleted after 24 hours.
create table if not exists chat_state (
  customer_id uuid primary key references customers(id) on delete cascade,
  shop_id uuid not null references shops(id) on delete cascade,
  memory_enc text,
  manual_until timestamptz,
  closed_notice_at timestamptz,
  expires_at timestamptz not null
);
create index if not exists chat_state_expires_idx on chat_state(expires_at);

-- Questions the bot could not answer, for the evening summary. Encrypted, 24 hours.
create table if not exists pending_questions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  question_enc text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists pending_questions_shop_idx on pending_questions(shop_id, created_at);

-- Alerts sent to shopkeepers from the bot number (counted in each shop's cost).
create table if not exists shop_alerts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null,
  as_template boolean not null default false,
  cost_inr numeric(12, 4) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists shop_alerts_shop_idx on shop_alerts(shop_id, created_at);

-- Alerts for the admin page (number health and similar).
create table if not exists admin_alerts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid references shops(id) on delete cascade,
  kind text not null,
  message text not null,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

-- When each shopkeeper last wrote to the bot number (24-hour free window).
create table if not exists bot_contacts (
  wa_number text primary key,
  last_inbound_at timestamptz not null
);

-- Monthly usage statements (cost + 20%). Payment is handled offline.
create table if not exists statements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  month date not null,
  replies integer not null,
  input_tokens bigint not null,
  output_tokens bigint not null,
  llm_cost_inr numeric(12, 2) not null,
  alert_cost_inr numeric(12, 2) not null,
  hosting_share_inr numeric(12, 2) not null,
  subtotal_inr numeric(12, 2) not null,
  markup_inr numeric(12, 2) not null,
  total_inr numeric(12, 2) not null,
  free_month boolean not null default false,
  created_at timestamptz not null default now(),
  unique (shop_id, month)
);

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

create table if not exists login_attempts (
  id bigserial primary key,
  login_key text not null,
  success boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_key_idx on login_attempts(login_key, created_at);

-- Webhook message ids already handled (Meta retries). Ids only, kept 2 days.
create table if not exists processed_messages (
  wamid text primary key,
  created_at timestamptz not null default now()
);

alter table admins enable row level security;
alter table shops enable row level security;
alter table shop_files enable row level security;
alter table customers enable row level security;
alter table customer_day enable row level security;
alter table chat_state enable row level security;
alter table pending_questions enable row level security;
alter table shop_alerts enable row level security;
alter table admin_alerts enable row level security;
alter table bot_contacts enable row level security;
alter table statements enable row level security;
alter table settings enable row level security;
alter table login_attempts enable row level security;
alter table processed_messages enable row level security;
