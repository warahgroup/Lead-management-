import crypto from "node:crypto";
import { config } from "../config";
import { getDb } from "../db";
import { decryptOrNull, encrypt } from "../crypto";
import { AnthropicLlm } from "./anthropic";
import { MockLlm } from "./mock";
import type { LlmClient } from "./types";

// The AI key can come from the ANTHROPIC_API_KEY environment variable, or be
// pasted by the admin in Admin > Settings (kept encrypted in the database).
// With neither, the simulated AI answers from the master prompt so the whole
// app still works in demo mode.

type Cached = { fingerprint: string; client: LlmClient };
const g = globalThis as unknown as { __llm?: Cached; __llmOverride?: LlmClient; __aiKeyCache?: { at: number; key: string | null } };

export type AiKeySource = "env" | "saved" | "none";

export async function getSavedAiKey(): Promise<string | null> {
  const cached = g.__aiKeyCache;
  if (cached && Date.now() - cached.at < 30_000) return cached.key;
  const db = await getDb();
  const r = await db.query<{ value: { keyEnc?: string } }>("select value from settings where key = 'ai'");
  const key = decryptOrNull(r.rows[0]?.value?.keyEnc ?? null);
  g.__aiKeyCache = { at: Date.now(), key };
  return key;
}

export async function saveAiKey(key: string | null): Promise<void> {
  const db = await getDb();
  if (key) {
    await db.query("insert into settings (key, value) values ('ai', $1) on conflict (key) do update set value = excluded.value", [
      JSON.stringify({ keyEnc: encrypt(key), last4: key.slice(-4), savedAt: new Date().toISOString() }),
    ]);
  } else {
    await db.query("delete from settings where key = 'ai'");
  }
  g.__aiKeyCache = undefined;
  g.__llm = undefined;
}

export async function aiKeyInfo(): Promise<{ source: AiKeySource; last4: string | null }> {
  if (config.anthropicApiKey) return { source: "env", last4: config.anthropicApiKey.slice(-4) };
  const db = await getDb();
  const r = await db.query<{ value: { keyEnc?: string; last4?: string } }>("select value from settings where key = 'ai'");
  const v = r.rows[0]?.value;
  return v?.keyEnc && decryptOrNull(v.keyEnc) ? { source: "saved", last4: v.last4 ?? null } : { source: "none", last4: null };
}

export async function activeAiKey(): Promise<string | null> {
  return config.anthropicApiKey ?? (await getSavedAiKey());
}

/** The AI client for this request: real when a key is set, simulated otherwise. */
export async function getLlm(): Promise<LlmClient> {
  if (g.__llmOverride) return g.__llmOverride;
  const key = await activeAiKey();
  const fingerprint = key ? crypto.createHash("sha256").update(key).digest("hex").slice(0, 16) : "mock";
  if (!g.__llm || g.__llm.fingerprint !== fingerprint) {
    g.__llm = { fingerprint, client: key ? new AnthropicLlm(key) : new MockLlm() };
  }
  return g.__llm.client;
}

export async function aiIsLive(): Promise<boolean> {
  if (g.__llmOverride) return !(g.__llmOverride instanceof MockLlm);
  return Boolean(await activeAiKey());
}

export function setLlmForTests(llm: LlmClient | undefined): void {
  g.__llmOverride = llm;
}

export * from "./types";
