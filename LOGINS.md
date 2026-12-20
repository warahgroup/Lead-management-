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
5. Scheduled jobs are in `vercel.json` (evening summary 8:30 PM IST, number health 9 AM IST, cleanup, statements on the 1st).

**Keep `ENCRYPTION_KEY` safe.** Changing it later makes saved WhatsApp tokens unreadable (shops would need to connect again).

## 3. Anthropic (AI replies)
1. console.anthropic.com > API keys → `ANTHROPIC_API_KEY`.
2. Pick the model in Admin > Settings. Opus is the default; Haiku is about 40x cheaper per reply.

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
   `phone_number_quality_update`, `account_update`.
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

## 6. GitHub
Already done: the code is in `warahgroup/whatsapp-automation`.

## After the keys are in
1. Log in at `/admin/login`, open Settings: every row should say Ready.
2. Create the first shop (Shops > New shop), send the shopkeeper the login ID and password.
3. The shopkeeper logs in, sets a password, fills in the shop information, tries the bot, then presses Connect WhatsApp.
