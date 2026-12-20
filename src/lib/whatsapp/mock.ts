import crypto from "node:crypto";
import type { OutboxItem, PhoneHealth, SenderCtx, WhatsAppClient } from "./types";
import { GraphError } from "./cloud";

// Records every message instead of sending it. Used in demo mode and tests.
export class MockWhatsApp implements WhatsAppClient {
  outbox: OutboxItem[] = [];
  health: PhoneHealth = { qualityRating: "GREEN", messagingLimit: "TIER_250" };
  /** Tests: Meta error codes the next template sends fail with, in order. */
  templateErrors: number[] = [];

  async sendText(ctx: SenderCtx, to: string, text: string) {
    this.push({ kind: "text", from: ctx.phoneNumberId, to, text });
  }
  async sendImage(ctx: SenderCtx, to: string, mediaId: string, caption?: string) {
    this.push({ kind: "image", from: ctx.phoneNumberId, to, mediaId, caption });
  }
  async sendDocument(ctx: SenderCtx, to: string, mediaId: string, filename: string, caption?: string) {
    this.push({ kind: "document", from: ctx.phoneNumberId, to, mediaId, filename, caption });
  }
  async uploadMedia() {
    return `mock-media-${crypto.randomUUID()}`;
  }
  async sendTemplate(ctx: SenderCtx, to: string, name: string, _lang: string, params: string[]) {
    const code = this.templateErrors.shift();
    if (code !== undefined) throw new GraphError(`Mock Meta error ${code}`, 400, code);
    this.push({ kind: "template", from: ctx.phoneNumberId, to, name, params });
  }
  async getPhoneHealth() {
    return this.health;
  }
  async exchangeCode() {
    return "mock-token";
  }
  async subscribeApp() {}
  async registerNumber() {}
  async startHistorySync() {}

  private push(item: OutboxItem) {
    this.outbox.push(item);
    if (this.outbox.length > 500) this.outbox.shift();
  }
}
