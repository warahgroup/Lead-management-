// Reads every setting from environment variables in one place.
// Demo mode runs with no outside accounts: an on-disk database (PGlite),
// local file storage, a fake WhatsApp sender and a rule-based fake AI.

function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export const config = {
  get demo(): boolean {
    return env("DEMO_MODE") === "true" || !env("DATABASE_URL");
  },
  get isProduction(): boolean {
    return process.env.NODE_ENV === "production";
  },
  get databaseUrl(): string | undefined {
    return env("DATABASE_URL");
  },
  get pgliteDir(): string {
    // Vercel's disk is read-only except /tmp, so the public demo keeps its data there (it resets).
    return env("PGLITE_DIR") ?? (process.env.VERCEL ? "/tmp/pglite" : ".data/pglite");
  },
  /** The demo running on a public address: anyone can open it, so keep real keys out of it. */
  get publicDemo(): boolean {
    return config.demo && config.isProduction && !config.appUrl.startsWith("http://localhost");
  },

  // Security
  get sessionSecret(): string {
    const s = env("SESSION_SECRET");
    if (s) {
      if (s.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
      return s;
    }
    if (!config.demo) throw new Error("SESSION_SECRET is required");
    return "demo-session-secret-change-me-0123456789abcdef";
  },
  get encryptionKey(): string {
    const k = env("ENCRYPTION_KEY");
    if (k) return k;
    if (!config.demo) throw new Error("ENCRYPTION_KEY is required");
    return "ZGVtby1lbmNyeXB0aW9uLWtleS0zMi1ieXRlcy0hISE="; // demo only
  },
  get cronSecret(): string | undefined {
    return env("CRON_SECRET");
  },
  get appUrl(): string {
    return env("APP_URL") ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
  },

  // Admin login (first admin is created from these if no admin exists yet)
  get adminLoginId(): string | undefined {
    return env("ADMIN_LOGIN_ID");
  },
  get adminPassword(): string | undefined {
    return env("ADMIN_PASSWORD");
  },

  // Anthropic
  get anthropicApiKey(): string | undefined {
    return env("ANTHROPIC_API_KEY");
  },
  get defaultModel(): string {
    return env("LLM_MODEL") ?? "claude-opus-5-5";
  },

  // Meta / WhatsApp Cloud API
  get metaAppId(): string | undefined {
    return env("META_APP_ID");
  },
  get metaAppSecret(): string | undefined {
    return env("META_APP_SECRET");
  },
  get metaConfigId(): string | undefined {
    return env("META_EMBEDDED_SIGNUP_CONFIG_ID");
  },
  get metaVerifyToken(): string | undefined {
    return env("META_WEBHOOK_VERIFY_TOKEN");
  },
  get graphVersion(): string {
    return env("META_GRAPH_VERSION") ?? "v24.0";
  },
  get registerOnConnect(): boolean {
    return env("META_REGISTER_ON_CONNECT") !== "false";
  },
  get botPhoneNumberId(): string | undefined {
    return env("BOT_PHONE_NUMBER_ID");
  },
  get botAccessToken(): string | undefined {
    return env("BOT_ACCESS_TOKEN");
  },
  get alertTemplateName(): string {
    return env("ALERT_TEMPLATE_NAME") ?? "shop_alert";
  },
  get alertTemplateLang(): string {
    return env("ALERT_TEMPLATE_LANG") ?? "en";
  },
  get adminWhatsappNumber(): string | undefined {
    return env("ADMIN_WHATSAPP_NUMBER");
  },
  get useMockWhatsapp(): boolean {
    return config.demo || !env("META_APP_SECRET");
  },

  // Instagram (Instagram API with Instagram Login)
  get igAppId(): string | undefined {
    return env("INSTAGRAM_APP_ID");
  },
  get igAppSecret(): string | undefined {
    return env("INSTAGRAM_APP_SECRET");
  },
  get igVerifyToken(): string | undefined {
    return env("INSTAGRAM_WEBHOOK_VERIFY_TOKEN") ?? env("META_WEBHOOK_VERIFY_TOKEN");
  },
  get igRedirectUri(): string {
    return `${config.appUrl.replace(/\/$/, "")}/api/instagram/callback`;
  },
  get useMockInstagram(): boolean {
    return config.demo || !env("INSTAGRAM_APP_SECRET");
  },

  // Storage
  get supabaseUrl(): string | undefined {
    return env("SUPABASE_URL");
  },
  get supabaseServiceKey(): string | undefined {
    return env("SUPABASE_SERVICE_ROLE_KEY");
  },
  get storageBucket(): string {
    return env("SUPABASE_BUCKET") ?? "shop-files";
  },
  get localStorageDir(): string {
    return env("LOCAL_STORAGE_DIR") ?? (process.env.VERCEL ? "/tmp/files" : ".data/files");
  },
};

export const LIMITS = {
  maxBrochures: 3,
  maxSamples: 30,
  samplesPerBatch: 5,
  maxImageBytes: 5 * 1024 * 1024,
  maxDocBytes: 10 * 1024 * 1024,
  memoryMessages: 6,
  memoryHours: 24,
  manualPauseMinutes: 30,
  maxReplyLines: 3,
  maxReplyChars: 400,
  maxInboundChars: 2000,
  maxPromptChars: 20000,
  maxQaItems: 60,
  defaultDailyLimit: 25,
};
