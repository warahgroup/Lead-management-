export interface ChatTurn {
  role: "customer" | "bot";
  text: string;
}

export interface BrochureRef {
  id: string;
  name: string;
}

export interface LlmRequest {
  model: string;
  shopName: string;
  masterPrompt: string;
  qa: { q: string; a: string }[];
  brochures: (BrochureRef & { text: string })[];
  sampleCount: number;
  history: ChatTurn[];
  message: string;
  languageInstruction: string;
}

export type LlmAction =
  | { type: "none" }
  | { type: "send_file"; fileId: string }
  | { type: "send_samples" }
  | { type: "handoff"; question: string };

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  model: string;
}

export interface LlmResult {
  text: string;
  action: LlmAction;
  usage: LlmUsage;
  refused: boolean;
}

/** Reads lead card fields from one customer message. */
export interface LeadExtractRequest {
  model: string;
  shopName: string;
  today: string; // YYYY-MM-DD, India date
  eventTypes: string[];
  packages: string[];
  lastAsked: string | null; // the question the bot asked last
  history: ChatTurn[];
  message: string;
}

export interface LeadExtractResult {
  fields: {
    eventType: string | null;
    eventDate: string | null;
    decideBy: string | null;
    place: string | null;
    package: string | null;
    budgetRupees: number | null;
    name: string | null;
    wantsCall: boolean;
  };
  summary: string | null;
  usage: LlmUsage | null;
}

export interface LlmClient {
  reply(req: LlmRequest): Promise<LlmResult>;
  /** Optional: the rule-based reader is used when this is missing or fails. */
  extractLead?(req: LeadExtractRequest): Promise<LeadExtractResult | null>;
}

/** US dollars per million tokens. Source: Anthropic list prices, Nov 2026. */
export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export const MODEL_CHOICES = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (cheapest)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (balanced)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (best answers)" },
];

export function costUsd(u: LlmUsage): number {
  const p = PRICES[u.model] ?? PRICES["claude-opus-5-5"];
  return (
    (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.cacheWrite) /
    1_000_000
  );
}
