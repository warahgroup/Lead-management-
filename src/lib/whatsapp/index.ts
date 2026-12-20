import { config } from "../config";
import { CloudWhatsApp } from "./cloud";
import { MockWhatsApp } from "./mock";
import type { WhatsAppClient } from "./types";

const g = globalThis as unknown as { __waClient?: WhatsAppClient; __waOverride?: WhatsAppClient };

export function getWhatsApp(): WhatsAppClient {
  if (g.__waOverride) return g.__waOverride;
  if (!g.__waClient) g.__waClient = config.useMockWhatsapp ? new MockWhatsApp() : new CloudWhatsApp();
  return g.__waClient;
}

export function setWhatsAppForTests(c: WhatsAppClient | undefined): void {
  g.__waOverride = c;
}

export * from "./types";
