import { config } from "./config";
import { getWhatsApp } from "./whatsapp";
import { normalizeNumber } from "./whatsapp/webhook";
import { botContactLastInbound, getSettings, recordShopAlert, type Shop } from "./repo";

// Alerts and summaries go to shopkeepers from Raghul's own bot number.
// Inside 24 hours of the shopkeeper's last message to the bot number a plain
// text is free; after that Meta needs an approved Utility template.

function botSender() {
  if (config.useMockWhatsapp) return { phoneNumberId: config.botPhoneNumberId ?? "demo-bot-number", token: "mock" };
  if (!config.botPhoneNumberId || !config.botAccessToken) return null;
  return { phoneNumberId: config.botPhoneNumberId, token: config.botAccessToken };
}

/** Template parameters can't hold new lines or long runs of spaces. */
export function templateSafe(text: string, max = 900): string {
  return text.replace(/\s*\n\s*/g, " | ").replace(/\s{2,}/g, " ").slice(0, max);
}

export async function notifyNumber(to: string, text: string, now = new Date()): Promise<{ sent: boolean; asTemplate: boolean }> {
  const sender = botSender();
  if (!sender) return { sent: false, asTemplate: false };
  const number = normalizeNumber(to);
  if (!number) return { sent: false, asTemplate: false };
  const wa = getWhatsApp();
  const last = await botContactLastInbound(number);
  const inWindow = last !== null && now.getTime() - last.getTime() < 23.5 * 3600 * 1000;
  try {
    if (inWindow) {
      await wa.sendText(sender, number, text.slice(0, 4000));
      return { sent: true, asTemplate: false };
    }
    await wa.sendTemplate(sender, number, config.alertTemplateName, config.alertTemplateLang, [templateSafe(text)]);
    return { sent: true, asTemplate: true };
  } catch (err) {
    console.error("Bot number send failed:", (err as Error).message);
    return { sent: false, asTemplate: false };
  }
}

export async function notifyShopkeeper(shop: Shop, kind: string, text: string, now = new Date()): Promise<boolean> {
  if (!shop.owner_phone) return false;
  const r = await notifyNumber(shop.owner_phone, text, now);
  if (r.sent) {
    const cost = r.asTemplate ? (await getSettings()).templateCostInr : 0;
    await recordShopAlert(shop.id, kind, r.asTemplate, cost);
  }
  return r.sent;
}

export async function notifyAdmin(text: string, now = new Date()): Promise<void> {
  if (config.adminWhatsappNumber) await notifyNumber(config.adminWhatsappNumber, text, now);
}
