import crypto from "node:crypto";
import { createPglite, runMigrations, setDbForTests, type Db } from "@/lib/db";
import { ensureSeed, DEMO } from "@/lib/db/seed";
import { setWhatsAppForTests } from "@/lib/whatsapp";
import { MockWhatsApp } from "@/lib/whatsapp/mock";
import { setLlmForTests } from "@/lib/llm";
import { MockLlm } from "@/lib/llm/mock";
import { setStoreForTests, type FileStore } from "@/lib/storage";
import type { InboundMessage } from "@/lib/whatsapp/webhook";

export class MemoryStore implements FileStore {
  files = new Map<string, Uint8Array>();
  async put(key: string, bytes: Uint8Array) {
    this.files.set(key, bytes);
  }
  async get(key: string) {
    const b = this.files.get(key);
    if (!b) throw new Error("missing");
    return b;
  }
  async remove(key: string) {
    this.files.delete(key);
  }
}

export interface TestEnv {
  db: Db;
  wa: MockWhatsApp;
  store: MemoryStore;
  shopId: string;
}

export async function setup(): Promise<TestEnv> {
  const db = await createPglite();
  await runMigrations(db);
  await ensureSeed(db);
  setDbForTests(db);
  const wa = new MockWhatsApp();
  setWhatsAppForTests(wa);
  setLlmForTests(new MockLlm());
  const store = new MemoryStore();
  setStoreForTests(store);
  const r = await db.query<{ id: string }>("select id from shops where login_id = $1", [DEMO.shop.loginId]);
  return { db, wa, store, shopId: r.rows[0].id };
}

/** Wednesday 16 Dec 2026, 11:30 AM India time: inside the demo shop's hours. */
export const OPEN_TIME = new Date("2026-12-16T06:00:00Z");

let n = 0;
export function newCustomer(): string {
  n += 1;
  return `9198${String(10000000 + n).slice(-8)}`;
}

export function msg(from: string, text: string, kind: InboundMessage["kind"] = "text"): InboundMessage {
  return {
    phoneNumberId: DEMO.shopPhoneNumberId,
    from,
    wamid: `wamid.${crypto.randomUUID()}`,
    timestamp: new Date(),
    kind,
    text,
  };
}

export function sentTo(wa: MockWhatsApp, to: string): { kind: string; text?: string }[] {
  return wa.outbox.filter((m) => m.to === to) as { kind: string; text?: string }[];
}
