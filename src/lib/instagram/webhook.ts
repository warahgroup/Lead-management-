// Instagram messaging webhooks (object "instagram"). Each entry is one shop's
// Instagram account; each messaging item is one message to or from it.

export interface IgInbound {
  igUserId: string; // the shop's account (entry.id / recipient.id)
  from: string; // customer's Instagram-scoped id
  mid: string;
  timestamp: Date;
  kind: "text" | "media" | "other";
  text: string;
}

export interface IgEcho {
  igUserId: string;
  to: string; // customer
  mid: string;
  timestamp: Date;
  byApp: boolean; // sent through an app (us), not typed in Instagram
}

function str(v: unknown): string {
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

function toDate(ts: unknown): Date {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return new Date();
  return new Date(n > 1e12 ? n : n * 1000);
}

export function parseIgWebhook(body: unknown): { messages: IgInbound[]; echoes: IgEcho[] } {
  const out = { messages: [] as IgInbound[], echoes: [] as IgEcho[] };
  const b = body as { object?: string; entry?: unknown[] };
  if (!b || b.object !== "instagram" || !Array.isArray(b.entry)) return out;
  for (const entry of b.entry as { id?: unknown; messaging?: unknown[] }[]) {
    const account = str(entry.id);
    if (!Array.isArray(entry.messaging)) continue;
    for (const m of entry.messaging as Record<string, unknown>[]) {
      const sender = str((m.sender as { id?: unknown } | undefined)?.id);
      const recipient = str((m.recipient as { id?: unknown } | undefined)?.id);
      const message = m.message as
        | { mid?: unknown; text?: unknown; is_echo?: unknown; attachments?: unknown[]; is_deleted?: unknown; app_id?: unknown }
        | undefined;
      if (!message || message.is_deleted) continue;
      const mid = str(message.mid);
      if (!mid) continue;
      if (message.is_echo) {
        // Sent from the shop's account: by the shopkeeper in the app, or by us.
        const igUserId = account || sender;
        if (igUserId && recipient) out.echoes.push({ igUserId, to: recipient, mid, timestamp: toDate(m.timestamp), byApp: Boolean(message.app_id) });
        continue;
      }
      const igUserId = account || recipient;
      if (!igUserId || !sender || sender === igUserId) continue;
      const text = str(message.text);
      const kind = text ? "text" : Array.isArray(message.attachments) && message.attachments.length ? "media" : "other";
      out.messages.push({ igUserId, from: sender, mid, timestamp: toDate(m.timestamp), kind, text });
    }
  }
  return out;
}
