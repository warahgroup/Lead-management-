import crypto from "node:crypto";
import type { IgAccount, IgCtx, IgOutboxItem, InstagramClient } from "./types";

// Records Instagram messages instead of sending them. Demo mode and tests.
export class MockInstagram implements InstagramClient {
  outbox: IgOutboxItem[] = [];

  async sendText(ctx: IgCtx, toIgsid: string, text: string): Promise<string> {
    const mid = `mock-ig-${crypto.randomUUID()}`;
    this.outbox.push({ from: ctx.igUserId, to: toIgsid, text, mid });
    if (this.outbox.length > 500) this.outbox.shift();
    return mid;
  }
  async exchangeCode(): Promise<IgAccount> {
    return { igUserId: `demo-ig-${crypto.randomUUID().slice(0, 8)}`, username: "demo_shop", token: "mock-ig-token" };
  }
  async subscribe() {}
  async refreshToken(token: string) {
    return token;
  }
  async profileName() {
    return null;
  }
}
