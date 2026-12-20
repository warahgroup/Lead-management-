import { AdminNav } from "@/components/admin/AdminNav";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { requireAdminPage } from "@/lib/auth";
import { config } from "@/lib/config";
import { MODEL_CHOICES } from "@/lib/llm";
import { getSettings } from "@/lib/repo";
import { aiKeyInfo } from "@/lib/llm";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireAdminPage();
  const settings = await getSettings();
  const ai = await aiKeyInfo();
  const status = [
    { label: "Database", ok: Boolean(config.databaseUrl), note: config.databaseUrl ? "Supabase Postgres" : "Demo database on this server" },
    { label: "File storage", ok: Boolean(config.supabaseUrl && config.supabaseServiceKey), note: "Supabase Storage, private bucket" },
    { label: "AI (Anthropic)", ok: ai.source !== "none", note: ai.source === "none" ? "Simulated answers until the key is added (below)" : ai.source === "env" ? "Live, key from the hosting settings" : "Live, key saved here" },
    { label: "WhatsApp (Meta)", ok: !config.useMockWhatsapp, note: config.useMockWhatsapp ? "Simulated until the Meta app keys are added" : "Live" },
    { label: "Embedded Signup", ok: Boolean(config.metaAppId && config.metaConfigId), note: "Lets shops connect their own number" },
    { label: "Instagram", ok: !config.useMockInstagram, note: config.useMockInstagram ? "Simulated until the Instagram app keys are added" : "Live (needs Meta app review for other shops' accounts)" },
    { label: "Alert number", ok: Boolean(config.botPhoneNumberId && config.botAccessToken), note: "Your own bot number that sends alerts and summaries" },
    { label: "Scheduled jobs", ok: Boolean(config.cronSecret), note: "Follow-ups, evening summary, number health, cleanup, statements" },
  ];
  return (
    <main className="page">
      <AdminNav active="settings" />
      <SettingsForm settings={settings} models={MODEL_CHOICES} status={status} ai={ai} publicDemo={config.publicDemo} />
    </main>
  );
}
