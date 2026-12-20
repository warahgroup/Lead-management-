import { getWhatsApp, type SenderCtx } from "./whatsapp";
import { getInstagram, igsidOf, type IgCtx } from "./instagram";
import { markProcessed, shopIgToken, shopToken, type Channel, type Shop } from "./repo";

// One place that sends a plain text to a customer on the right channel.

export function waCtx(shop: Shop): SenderCtx | null {
  const token = shopToken(shop);
  return shop.phone_number_id && token ? { phoneNumberId: shop.phone_number_id, token } : null;
}

export function igCtx(shop: Shop): IgCtx | null {
  const token = shopIgToken(shop);
  return shop.ig_user_id && token ? { igUserId: shop.ig_user_id, token } : null;
}

/** Remembers our own Instagram sends so their echo webhooks don't pause the bot. */
export async function rememberIgSend(mid: string): Promise<void> {
  if (mid) await markProcessed(`igsent:${mid}`);
}

export async function sendText(shop: Shop, channel: Channel, contact: string, text: string): Promise<void> {
  if (channel === "instagram") {
    const ctx = igCtx(shop);
    const igsid = igsidOf(contact);
    if (!ctx || !igsid) throw new Error("Instagram is not connected for this shop");
    await rememberIgSend(await getInstagram().sendText(ctx, igsid, text));
    return;
  }
  const ctx = waCtx(shop);
  if (!ctx) throw new Error("WhatsApp is not connected for this shop");
  await getWhatsApp().sendText(ctx, contact, text);
}
