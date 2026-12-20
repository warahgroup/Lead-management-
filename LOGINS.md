# Logins and keys needed to go live

Everything runs today in demo mode. These are the accounts and values needed to switch each part to live.
Do them in this order; each step lists the environment variables it fills (see `.env.example`).

## 1. Supabase (database + file storage)
1. Create a free project at supabase.com (region: Mumbai, `ap-south-1`).
2. Project Settings > Database > Connection string > "Transaction pooler" URI → `DATABASE_URL`.
3. Project Settings > API → `SUPABASE_URL` and the `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`.
4. Run once: `DATABASE_URL=... npm run db:migrate` (or just start the app; it migrates on first start).

Row Level Security is switched on for every table with no public policies, so the public Supabase API can't read anything. Only the server (direct database connection) can.

## 2. Hosting (Vercel)
1. Import the GitHub repo `warahgroup/whatsapp-automation` in Vercel.
2. Add all environment variables (Settings > Environment Variables).
3. Make the secrets: `openssl rand -base64 32` for `SESSION_SECRET` and `ENCRYPTION_KEY`, `openssl rand -hex 24` for `CRON_SECRET`.
4. Set `APP_URL` to the final address, and `ADMIN_LOGIN_ID` / `ADMIN_PASSWORD` for your admin login.
5. Scheduled jobs are in `vercel.json` (follow-ups 10:30 AM IST, evening summary 8:30 PM IST, number health 9 AM IST, cleanup, statements on the 1st). On Vercel Pro, run follow-ups every 15 minutes (`*/15 * * * *`).

**Keep `ENCRYPTION_KEY` safe.** Changing it later makes saved WhatsApp tokens unreadable (shops would need to connect again).

## 3. Anthropic (AI replies and lead reading)
1. console.anthropic.com > API keys > Create key.
2. Easiest: log in at `/admin/login` > Settings > **AI key**, paste it, press **Check and save**. It's checked with a free call and kept encrypted.
   Or put it in Vercel as `ANTHROPIC_API_KEY` (that one wins).
3. Pick the models in Admin > Settings: replies (Opus by default; Haiku is about 40x cheaper) and lead reading (Haiku by default).
Until the key is added, the bot gives simulated answers, so everything else can be tried.

## 4. Meta app (shops connect their own numbers)
1. Meta Business portfolio for Raghul's company, **business verification done**.
2. developers.facebook.com > Create app > type Business > add the WhatsApp product.
3. App ID and App secret → `META_APP_ID`, `META_APP_SECRET`.
4. Become a **Tech Provider** (WhatsApp > Partner solutions / onboarding steps in the app dashboard).
5. Facebook Login for Business > Configurations > create one for **WhatsApp Embedded Signup** with the
   "WhatsApp Business app" (coexistence) onboarding → Configuration ID → `META_EMBEDDED_SIGNUP_CONFIG_ID`.
6. Add the app domain (`APP_URL` host) to App domains and to the allowed domains for the JS SDK.
7. Webhook: callback URL `https://<APP_URL host>/api/webhooks/whatsapp`, verify token = any random text →
   `META_WEBHOOK_VERIFY_TOKEN`. Subscribe the fields: `messages`, `smb_message_echoes`,
   `phone_number_quality_update`, `account_update`, `message_template_status_update`,
   `message_template_quality_update` (the last two pause follow-ups when a template goes bad).
8. App Review: request advanced access for `whatsapp_business_messaging` and `whatsapp_business_management`, then switch the app to Live.

To check with the first real shop: the connect pop-up, that the bot replies, that a hand reply pauses the bot (echoes arrive), and whether the number registration step is needed (`META_REGISTER_ON_CONNECT`).

## 5. Raghul's own bot number (alerts and evening summaries)
1. A new SIM number that is **not** on any WhatsApp app.
2. Add it to the same WhatsApp Business Account in WhatsApp Manager, verify it, and register it.
3. Phone number ID → `BOT_PHONE_NUMBER_ID`.
4. Business Settings > System users > create one, give it the app and the WhatsApp account, generate a permanent token with
   `whatsapp_business_messaging` and `whatsapp_business_management` → `BOT_ACCESS_TOKEN`.
5. WhatsApp Manager > Message templates > create a **Utility** template named `shop_alert`, language English,
   body: `{{1}}` (one variable). Wait for approval.
6. Your own WhatsApp number → `ADMIN_WHATSAPP_NUMBER` (gets number-health alerts).

Tip for shopkeepers: if they send "hi" to the bot number once, alerts for the next 24 hours go as free plain messages instead of the paid template.

## 6. Instagram (needs Meta app review before other shops can connect)
1. In the same Meta app: Add product > **Instagram** > "API setup with Instagram business login".
2. Instagram app ID and secret (shown there, not the Facebook ones) → `INSTAGRAM_APP_ID`, `INSTAGRAM_APP_SECRET`.
3. Business login settings > OAuth redirect URI: `https://<APP_URL host>/api/instagram/callback` (exactly).
4. Webhooks: callback URL `https://<APP_URL host>/api/webhooks/instagram`, verify token = `INSTAGRAM_WEBHOOK_VERIFY_TOKEN`
   (or the WhatsApp one if you leave it empty). Subscribe the field `messages`.
5. Permissions: `instagram_business_basic` and `instagram_business_manage_messages`. Until **App Review** gives
   Advanced Access, only Instagram accounts added as testers in the app can connect. App Review needs a screen
   recording of a shop connecting and the bot replying.
6. Each shop's Instagram must be a Business or Creator account. Tip: connect WhatsApp first; a connected Instagram can
   block WhatsApp coexistence onboarding in some cases.
To check with the first real shop: the connect page, that a DM gets a reply, that a hand reply in Instagram pauses the bot,
and that the shop's name shows on the lead.

## 7. Follow-up templates (per shop, in the shop's own WhatsApp Manager)
Follow-ups after 24 hours must be Meta-approved **Marketing** templates. For each shop, create up to 3, for example:
- `lead_followup_1`: "Hi {{1}}, {{2}} here. Did you get a chance to see the packages for {{3}}?" Buttons: Yes / Call me / Not now
- `lead_followup_2`: "Hi {{1}}, sharing one of our recent decorations from {{2}}. Shall I send more for {{3}}?" Buttons: Yes / Call me / Not now
- `lead_followup_3`: "Hi {{1}}, shall {{2}} keep {{3}} open for you?" Buttons: Yes / Call me / Not now
`{{1}}` customer name, `{{2}}` shop name, `{{3}}` event date. File them as **Marketing**, never Utility.
Then type the names in the shop's Lead setup tab (or the admin can). Without names, the shopkeeper gets "follow up by hand" tasks instead.
Each template costs the shop about ₹1 with GST (billed by Meta to the shop; figure not checked on Meta's rate card).

## 8. GitHub
Already done: the code is in `warahgroup/Lead-management-`.

## After the keys are in
1. Log in at `/admin/login`, open Settings: every row should say Ready.
2. Add the first business (Shops > + Add a business), copy the welcome message and send it to the shopkeeper.
3. The shopkeeper logs in, sets a password, fills in the shop information and Lead setup (packages, area, booked dates), tries the bot,
   then presses **Connect WhatsApp** and **Connect Instagram**.
