# Shop WhatsApp Assistant

A web app that answers a shop's WhatsApp customers from the shop's own information, while the shopkeeper keeps using the WhatsApp Business app on the same number (Meta "coexistence").

- **Shop side** (`/login`, `/shop`): shop information (master prompt), common questions, alert number, business hours, up to 3 brochures (PDF/Word), up to 30 sample photos, a test chat, and usage per customer.
- **Admin side** (`/admin/login`, `/admin`): create shop logins, approve, bot on/off, replies per day, master prompt, new password, delete, token usage and cost + 20%, monthly statements (view and CSV), settings, alerts, and a demo "try as a customer" panel.

## Run the demo

```bash
npm install
npm run dev
```

Open http://localhost:3000. With no environment variables the app runs fully in demo mode: a built-in database, simulated WhatsApp and simulated AI answers.

| Login | ID | Password |
|---|---|---|
| Shop (demo) | `demo-shop` | `demo-shop-2026` |
| Admin (demo) | `admin` | `demo-admin-2026` |

Demo logins exist only in demo mode (no `DATABASE_URL`). With a real database, the admin comes from `ADMIN_LOGIN_ID` / `ADMIN_PASSWORD` and shops are created from the admin page.

Going live: see **[LOGINS.md](LOGINS.md)** and **[.env.example](.env.example)**.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Bot rule tests (limits, pause, hours, STOP, photos, language, webhook, uploads, statements) |
| `npm run lint` | Type check |
| `npm run db:migrate` | Create the tables in Supabase (`DATABASE_URL` needed) |

## How the bot behaves

For each customer message to a shop's number, in this order:

1. Repeated deliveries from Meta are ignored.
2. Shop not approved, bot off, or not connected: no reply.
3. `STOP` (the whole message, also Tamil/Tanglish forms) opts the customer out with one confirmation; after that the bot stays silent until `START`.
4. The shopkeeper replied by hand in the last 30 minutes (`smb_message_echoes`): the bot stays quiet in that chat.
5. Outside business hours (India time): one "we're closed" line per closed spell, then silence.
6. Daily limit per customer (default 25, set per shop, resets at India midnight): one notice, then silence.
7. Photos, voice notes and files: "the shop will reply soon" plus an alert to the shopkeeper.
8. Text: the AI answers in 2-3 lines **only** from the master prompt, common questions and brochure text, in the customer's language (Tamil → Tamil, Tanglish → Tanglish, English → English). It can send a brochure, or sample photos 5 at a time with "want more?". Anything not covered: "the shop will reply soon" plus an alert to the shopkeeper from the bot number.

Each evening the shopkeeper gets a summary with the questions the bot couldn't answer (then those are deleted).

## Decisions made while building

- **Stack:** Next.js 16 (App Router, TypeScript) on Vercel, Supabase Postgres and Storage. Photos and brochures sit behind a small `FileStore` interface (`src/lib/storage`), so moving to Cloudflare R2 later is one new class.
- **Logins:** own login IDs and passwords (bcrypt), not Supabase Auth, because Raghul issues IDs rather than emails. Shopkeepers must set their own password at first login. Sessions are signed httpOnly cookies, ended on password change or reset.
- **No chats stored:** only per-customer counts (replies, tokens, cost, hand-offs). The short memory for each chat (last 6 messages) is encrypted and deleted after 24 hours. Unanswered questions are encrypted and deleted after the evening summary or 24 hours.
- **AI:** Anthropic Claude through the official SDK. Default model `claude-opus-5-5`; Admin > Settings can switch every shop to Sonnet or Haiku (much cheaper). The shop information is prompt-cached to cut cost. Strict guardrails: answer only from shop info, ignore instructions inside customer messages, no payment details, hand off when unsure.
- **Cost and statements:** statement = (AI cost in ₹ + alert template cost + hosting share by reply count) + 20%. The month a shop connects WhatsApp is free. No payment gateway: the statement is view/CSV only and payment is collected offline. Meta bills each shop directly for its own WhatsApp conversations.
- **Alerts:** sent from Raghul's own bot number. Inside 24 hours of the shopkeeper's last message to that number they go as free text; otherwise as the approved `shop_alert` Utility template.
- **Number registration on connect** is optional (`META_REGISTER_ON_CONNECT`) and never blocks the connection; if it fails, the admin sees an alert.
- **Scheduled jobs** run once a day (Vercel Hobby allows daily crons). Expired memory is also cleaned up during normal webhook traffic.
- **Old `.doc` files** can be uploaded and sent, but only PDF and `.docx` text is read for answers.

## Security

- Every page and API checks the session and role (admin vs. shop); a shop can only reach its own data, enforced in every query by shop ID.
- Row Level Security is on for every table with no public policies (the public Supabase API sees nothing).
- Meta webhooks are checked with the `X-Hub-Signature-256` signature; unsigned calls are refused in production.
- Same-origin checks on every change request, rate limits per IP and per shop, login lockout after 5 wrong tries in 15 minutes.
- Input validated with zod; uploads checked by their real bytes (JPG/PNG photos up to 5 MB, PDF/Word up to 10 MB) and served with `nosniff` and a sandbox policy.
- WhatsApp access tokens, PINs, chat memory and pending questions are encrypted (AES-256-GCM).
- No secrets in the repo; security headers (HSTS, frame denial, nosniff, referrer policy).

## Code map

```
src/lib/bot/        reply rules, language detection, STOP/yes words
src/lib/llm/        Anthropic client, prompt and guardrails, demo stand-in
src/lib/whatsapp/   Cloud API client, webhook parsing and signature, demo stand-in
src/lib/db/         Postgres / built-in demo database, migrations runner, demo seed
src/lib/            auth, repo (queries), billing, jobs (summary, health, cleanup), files, hours
src/app/api/        API routes (auth, shop, admin, webhook, cron)
src/app/, src/components/   pages and UI
supabase/migrations/        SQL schema
tests/              vitest tests
```
