import { AdminNav } from "@/components/admin/AdminNav";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { requireAdminPage } from "@/lib/auth";
import { config } from "@/lib/config";
import { MODEL_CHOICES } from "@/lib/llm";
import { getSettings } from "@/lib/repo";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  await requireAdminPage();
  const settings = await getSettings();
  const status = [
    { label: "Database", ok: Boolean(config.databaseUrl), note: config.databaseUrl ? "Supabase Postgres" : "Demo database on this server" },
    { label: "File storage", ok: Boolean(config.supabaseUrl && config.supabaseServiceKey), note: "Supabase Storage, private bucket" },
    { label: "AI (Anthropic)", ok: !config.useMockLlm, note: config.useMockLlm ? "Simulated answers until the key is added" : "Live" },
    { label: "WhatsApp (Meta)", ok: !config.useMockWhatsapp, note: config.useMockWhatsapp ? "Simulated until the Meta app keys are added" : "Live" },
    { label: "Embedded Signup", ok: Boolean(config.metaAppId && config.metaConfigId), note: "Lets shops connect their own number" },
    { label: "Alert number", ok: Boolean(config.botPhoneNumberId && config.botAccessToken), note: "Your own bot number that sends alerts and summaries" },
    { label: "Scheduled jobs", ok: Boolean(config.cronSecret), note: "Evening summary, number health, cleanup, statements" },
  ];
  return (
    <main className="page">
      <AdminNav active="settings" />
      <SettingsForm settings={settings} models={MODEL_CHOICES} status={status} />
    </main>
  );
}
