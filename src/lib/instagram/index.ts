import { config } from "../config";
import { CloudInstagram } from "./cloud";
import { MockInstagram } from "./mock";
import type { InstagramClient } from "./types";

const g = globalThis as unknown as { __igClient?: InstagramClient; __igOverride?: InstagramClient };

export function getInstagram(): InstagramClient {
  if (g.__igOverride) return g.__igOverride;
  if (!g.__igClient) g.__igClient = config.useMockInstagram ? new MockInstagram() : new CloudInstagram();
  return g.__igClient;
}

export function setInstagramForTests(c: InstagramClient | undefined): void {
  g.__igOverride = c;
}

/** Customers from Instagram are stored as "ig:<instagram-scoped id>". */
export function igContact(igsid: string): string {
  return `ig:${igsid}`;
}

export function igsidOf(contact: string): string | null {
  return contact.startsWith("ig:") ? contact.slice(3) : null;
}

export * from "./types";
