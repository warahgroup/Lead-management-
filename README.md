# Shop Leads Assistant

Lead management for shops on WhatsApp and Instagram. Every enquiry becomes a lead card: the bot answers from the shop's own information, asks a few friendly questions one at a time (what, which date, where, which package), runs the **date test**, scores the lead Hot, Warm or Cold, alerts the shopkeeper about Hot leads, and follows up quiet leads **inside Meta's rules**. The shopkeeper keeps using the WhatsApp Business app on the same number (Meta "coexistence").

Built on the WhatsApp shop bot (`warahgroup/whatsapp-automation`), which is the answering brain here.

- **Shop side** (`/login`, `/shop`): Home (hot leads, tasks, connect WhatsApp and Instagram in one tap each), **Leads** (board with filters and search, lead card with score reasons, Call, Quoted / Won / Lost), **Follow-ups** (your tasks, what the bot will send and when, the safety rules), Bot answers, **Lead setup** (questions, event types, packages, service area, notice days, booked dates, points, follow-up templates), brochures and photos, and Try the bot with a live lead card preview.
- **Admin side** (`/admin/login`, `/admin`): add a business (with a ready welcome message to send), approve, bot on/off, **Health** (red flags per shop before a ban), statements, settings with the **AI key**.

## Run the demo

```bash
npm install
npm run dev
npm run demo:leads   # optional: fills the demo shop with sample leads (stop the dev server first)
```

Open http://localhost:3000. With no environment variables the app runs fully in demo mode: a built-in database, simulated WhatsApp, Instagram and AI answers.

| Login | ID | Password |
|---|---|---|
| Shop (demo) | `demo-shop` | `demo-shop-2026` |
| Admin (demo) | `admin` | `demo-admin-2026` |

Going live: see **[LOGINS.md](LOGINS.md)** and **[.env.example](.env.example)**.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server |
| `npm test` | Bot and lead tests (date test, scoring, follow-up caps, STOP, Instagram, AI merge, clean-up, webhooks) |
| `npm run lint` | Type check |
| `npm run db:migrate` | Create the tables in Supabase (`DATABASE_URL` needed) |
| `npm run demo:leads` | Sample leads for the demo shop (demo database only) |

## How a lead moves

1. **Customer writes first** on WhatsApp or Instagram. Nothing starts until they do; that is the opt-in.
2. **Lead card is made** (one open card per person). WhatsApp gives the profile name, so the bot doesn't ask for it.
3. **The bot answers their question first** from the master prompt (2-3 lines, same language: Tamil, Tanglish or English), then asks **one** question: what it's for, which date, which hall or area, which package, and their name. It never asks the same thing twice in a row, and at most 6 questions per lead. A short reply to its own question ("14 feb", "Kalyana Mahal") goes to the lead flow, not to the AI as a new question.
4. **Date test**: reads "14th Feb", "next Sunday", "naalai", "14/2"; past or more than 18 months away is asked again once; inside the shop's notice period goes to the shopkeeper as urgent; a booked date gets a kind "already booked" and the two nearest free dates.
5. **Score** from the shop's points (defaults from the plan: free date +25, within 60 days +15, package at or above minimum +20, in service area +10, asked price/photos/visit +10, replies same day +10, gave name +10, booked date −20, outside area −20, no reply after 2 follow-ups −15). 70+ Hot, 40-69 Warm, else Cold. Every point is shown on the card.
6. **Hot**: an alert to the shopkeeper's WhatsApp at once ("Hot lead… Call +91… now"), the customer hears "our team will call you shortly", and the shopkeeper gets a Call task. Hot leads get **no** automatic templates.
7. **Follow-ups** when a lead goes quiet (see below).
8. **Shopkeeper closes**: Quoted, Won (with amount), Lost (with a reason).
9. **Clean-up**: lost and cold leads are deleted 90 days after the last activity, other open leads after 180 days; won leads keep only name, event, place, package and amount. Raw chats are still never stored (the 6-message memory is encrypted and deleted after 24 hours).

A one-time notice goes with the first reply: "(Shop assistant here. We save your enquiry details to follow up. Reply STOP anytime.)" This covers Meta's bot disclosure advice and India's DPDP notice.

## Follow-ups and ban safety (enforced in code, not only in the prompt)

- Only people who wrote first. There is no import-and-send feature.
- One gentle free-text nudge inside the 24-hour window (about 4 hours after the bot's question), if the bot is waiting for an answer.
- WhatsApp: at most **3 Marketing templates per lead** (next day, day 3, day 7; timed to the decision date when the customer gave one), **never 2 on one day**, only **10 AM-7 PM India time** on days the shop is open. Meta error 131049 (marketing limit for that person) is retried once the next day; 131050 (they turned off marketing messages) stops follow-ups.
- **STOP** (also Tamil/Tanglish forms) and **"not now" / "venda"** end every follow-up on every channel at once.
- **Instagram**: the bot replies only inside 24 hours and never uses the Human Agent tag; after that the shopkeeper gets a "reply by hand" task with the time left in the 7-day window.
- Templates that Meta marks RED, PAUSED or DISABLED pause the whole shop's follow-ups (1 day, or 7 days when disabled) and alert you and the shopkeeper. Number quality RED pauses them for 7 days.
- The bot answers only about the shop, offers a person whenever asked ("call me", "owner kitta pesanum"), and when someone sincerely asks "are you a bot?" it says it is the shop's AI assistant. It never claims to be human.
- Shopkeeper replies by hand (WhatsApp or Instagram) pause the bot in that chat for 30 minutes.
- Coexistence: if the WhatsApp Business app isn't used for 10 days, the shopkeeper gets a reminder (weekly), and the admin sees it on Health from 10 days.
- Admin **Health** shows red flags first: number and template quality, STOP rate, "not now" after follow-ups, app idle days, high-risk goods, paused follow-ups.
- Adding a business asks what they sell; alcohol, tobacco, betting and similar stay unapproved until you check.

## Decisions made while building

- **Separate app** in `warahgroup/Lead-management-`, started from the WhatsApp shop bot code so both stay working on their own.
- **Lead details are read by rules first** (dates, packages, places, budgets like "50k" or "2 lakh", Tanglish event words). When the AI key is set, a small model (`claude-haiku-5-5` by default, changeable in Admin > Settings) also reads each message with structured output; rules win for dates, and the AI fills only what rules missed. Every date the AI gives still goes through the date test in code.
- **AI key**: paste it once in Admin > Settings > AI key (checked with a free call, kept encrypted), or set `ANTHROPIC_API_KEY` in Vercel (that one wins). Without a key everything works with simulated answers.
- **Follow-up timing**: the follow-up job runs once a day at 10:30 AM IST from Vercel (Hobby allows daily jobs only) and also every 10 minutes while webhooks arrive. On Vercel Pro, change `/api/cron/followups` in `vercel.json` to `*/15 * * * *`.
- **Template values**: each follow-up template gets `{{1}}` customer name, `{{2}}` shop name, `{{3}}` event date. Demo mode uses `lead_followup_1..3`; with no template names set in live mode, the shopkeeper gets "follow up by hand" tasks instead.
- **Instagram photos and brochures** aren't sent on Instagram; the bot asks for the customer's WhatsApp number instead.
- **Instagram echoes**: our own sends are remembered so their echoes don't pause the bot; echoes are handled 3 seconds after messages for safety.
- **Email** is not built yet (plan phase 4).

## Security

- Every page and API checks the session and role; a shop only reaches its own leads, enforced in every query by shop ID.
- Row Level Security on for every table with no public policies.
- WhatsApp and Instagram webhooks are checked with `X-Hub-Signature-256`; unsigned calls are refused in production.
- Instagram connect uses Instagram's own login page with a one-time state cookie; the app never sees the password. Tokens are encrypted and refreshed before they expire (about 60 days).
- Lead details, chat memory, pending questions, WhatsApp and Instagram tokens and the AI key are encrypted (AES-256-GCM).
- Same-origin checks, rate limits, login lockout, zod validation, security headers, no secrets in the repo.

## Code map

```
src/lib/leads/      settings, date test, qualification and scoring, lines in 3 languages,
                    lead engine, follow-up planner and sender, storage, views
src/lib/instagram/  Instagram API client, webhook parsing, demo stand-in
src/lib/bot/        reply rules (all channels), language detection, STOP / bot / person / not-now words
src/lib/llm/        Anthropic client (answers and lead reading), AI key, demo stand-in
src/lib/whatsapp/   Cloud API client, webhook parsing (messages, echoes, template quality)
src/lib/            auth, repo, channels, risk check, billing, jobs, files, hours
src/app/api/        API routes (auth, shop, admin, webhooks, cron, Instagram connect)
supabase/migrations/        SQL schema (0002_leads.sql adds leads)
tests/              vitest tests
```
