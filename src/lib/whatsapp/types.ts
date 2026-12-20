export interface SenderCtx {
  phoneNumberId: string;
  token: string;
}

export interface PhoneHealth {
  qualityRating: string | null; // GREEN | YELLOW | RED | UNKNOWN
  messagingLimit: string | null; // e.g. TIER_250, TIER_2K
}

export interface WhatsAppClient {
  sendText(ctx: SenderCtx, to: string, text: string): Promise<void>;
  sendImage(ctx: SenderCtx, to: string, mediaId: string, caption?: string): Promise<void>;
  sendDocument(ctx: SenderCtx, to: string, mediaId: string, filename: string, caption?: string): Promise<void>;
  uploadMedia(ctx: SenderCtx, bytes: Uint8Array, mime: string, filename: string): Promise<string>;
  sendTemplate(ctx: SenderCtx, to: string, name: string, lang: string, bodyParams: string[]): Promise<void>;
  getPhoneHealth(ctx: SenderCtx): Promise<PhoneHealth>;
  exchangeCode(code: string): Promise<string>;
  subscribeApp(wabaId: string, token: string): Promise<void>;
  registerNumber(phoneNumberId: string, token: string, pin: string): Promise<void>;
  startHistorySync(phoneNumberId: string, token: string): Promise<void>;
}

export type OutboxItem =
  | { kind: "text"; from: string; to: string; text: string }
  | { kind: "image"; from: string; to: string; mediaId: string; caption?: string }
  | { kind: "document"; from: string; to: string; mediaId: string; filename: string; caption?: string }
  | { kind: "template"; from: string; to: string; name: string; params: string[] };
