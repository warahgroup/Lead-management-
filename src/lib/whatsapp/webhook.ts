import crypto from "node:crypto";

// Meta signs each webhook body with the app secret (X-Hub-Signature-256).
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export type MessageKind = "text" | "media" | "other";

export interface InboundMessage {
  phoneNumberId: string;
  from: string;
  wamid: string;
  timestamp: Date;
  kind: MessageKind;
  text: string; // empty for media
  profileName?: string; // the customer's WhatsApp profile name, when Meta sends it
}

export interface EchoMessage {
  phoneNumberId: string;
  to: string; // the customer
  timestamp: Date;
}

export interface HealthEvent {
  displayPhone: string;
  event: string;
  currentLimit?: string;
}

/** Meta's verdict on one of a shop's message templates. */
export interface TemplateEvent {
  wabaId: string;
  name: string;
  event: string; // APPROVED, PAUSED, DISABLED, REJECTED... or the quality score
  quality?: string; // GREEN | YELLOW | RED | UNKNOWN
}

export interface ParsedWebhook {
  messages: InboundMessage[];
  echoes: EchoMessage[];
  health: HealthEvent[];
  templates: TemplateEvent[];
}

const MEDIA_TYPES = new Set(["image", "audio", "video", "document", "sticker", "voice"]);

function toDate(ts: unknown): Date {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000) : new Date();
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function parseWebhook(body: unknown): ParsedWebhook {
  const out: ParsedWebhook = { messages: [], echoes: [], health: [], templates: [] };
  const b = body as { entry?: unknown[] };
  if (!b || !Array.isArray(b.entry)) return out;
  for (const entry of b.entry) {
    const wabaId = str((entry as { id?: unknown }).id);
    const changes = (entry as { changes?: unknown[] }).changes;
    if (!Array.isArray(changes)) continue;
    for (const ch of changes) {
      const { field, value } = ch as { field?: string; value?: Record<string, unknown> };
      if (!value) continue;
      const meta = value.metadata as { phone_number_id?: string } | undefined;
      const phoneNumberId = str(meta?.phone_number_id);

      if (field === "messages" && Array.isArray(value.messages)) {
        const names = new Map<string, string>();
        if (Array.isArray(value.contacts)) {
          for (const c of value.contacts as { wa_id?: unknown; profile?: { name?: unknown } }[]) {
            const n = str(c.profile?.name).trim();
            if (n) names.set(str(c.wa_id), n.slice(0, 60));
          }
        }
        for (const m of value.messages as Record<string, unknown>[]) {
          const type = str(m.type);
          let text = "";
          let kind: MessageKind = "other";
          if (type === "text") {
            text = str((m.text as { body?: string } | undefined)?.body);
            kind = "text";
          } else if (type === "interactive") {
            const i = m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined;
            text = str(i?.button_reply?.title) || str(i?.list_reply?.title);
            kind = text ? "text" : "other";
          } else if (type === "button") {
            text = str((m.button as { text?: string } | undefined)?.text);
            kind = text ? "text" : "other";
          } else if (MEDIA_TYPES.has(type)) {
            kind = "media";
          }
          const from = str(m.from);
          const wamid = str(m.id);
          if (!phoneNumberId || !from || !wamid) continue;
          out.messages.push({ phoneNumberId, from, wamid, timestamp: toDate(m.timestamp), kind, text, profileName: names.get(from) });
        }
      }

      if (field === "smb_message_echoes" && Array.isArray(value.message_echoes)) {
        for (const e of value.message_echoes as Record<string, unknown>[]) {
          const to = str(e.to);
          if (phoneNumberId && to) out.echoes.push({ phoneNumberId, to, timestamp: toDate(e.timestamp) });
        }
      }

      if (field === "message_template_status_update" || field === "message_template_quality_update") {
        const name = str(value.message_template_name);
        const quality = str(value.new_quality_score) || undefined;
        const event = str(value.event) || (quality ? `QUALITY_${quality}` : "");
        if (wabaId && name && event) out.templates.push({ wabaId, name, event, quality });
      }

      if (field === "phone_number_quality_update" || field === "account_update") {
        const event = str(value.event);
        const displayPhone = str(value.display_phone_number) || str(value.phone_number);
        if (event) out.health.push({ displayPhone, event, currentLimit: str(value.current_limit) || undefined });
      }
    }
  }
  return out;
}

/** Keeps digits only, so "+91 90000 00000" and "919000000000" match. */
export function normalizeNumber(n: string): string {
  return n.replace(/\D/g, "");
}
