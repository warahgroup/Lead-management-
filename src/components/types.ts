// Plain data passed from server pages to the browser.

export interface HoursDay {
  closed: boolean;
  open: string;
  close: string;
}
export type Hours = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", HoursDay>;

export interface FileInfo {
  id: string;
  kind: "brochure" | "sample";
  name: string;
  size: number;
  hasText: boolean;
}

export interface UsageRow {
  number: string;
  repliesToday: number;
  repliesMonth: number;
  tokensMonth: number;
  handoffsMonth: number;
  lastSeen: string;
  optedOut: boolean;
}

export interface ShopView {
  id: string;
  name: string;
  loginId: string;
  approved: boolean;
  botEnabled: boolean;
  connected: boolean;
  displayPhone: string | null;
  ownerPhone: string | null;
  masterPrompt: string;
  qa: { q: string; a: string }[];
  hours: Hours;
  dailyLimit: number;
  quality: string | null;
  messagingLimit: string | null;
}

export interface MetaSetup {
  appId: string | null;
  configId: string | null;
  graphVersion: string;
}

// ---------- leads ----------

export type LeadStage = "new" | "qualified" | "quoted" | "won" | "lost";
export type LeadTemperature = "hot" | "warm" | "cold";

export interface LeadView {
  id: string;
  channel: "whatsapp" | "instagram";
  contactLabel: string;
  phone: string | null; // for the Call button (WhatsApp leads)
  name: string | null;
  eventType: string | null;
  eventDate: string | null;
  eventDateLabel: string | null;
  dateStatus: "unknown" | "free" | "booked" | "rush" | "invalid";
  decideByLabel: string | null;
  place: string | null;
  package: string | null;
  budget: number | null;
  score: number;
  temperature: LeadTemperature;
  stage: LeadStage;
  reasons: { points: number; text: string }[];
  summary: string;
  lastInboundAt: string | null;
  createdAt: string;
  wonAmount: number | null;
  lostReason: string | null;
  optedOut: boolean;
  followUpsStopped: boolean;
  replyByHandUntil: string | null; // Instagram: the 7-day window for a person's reply
  deleteAfter: string | null;
}

export interface FollowUpView {
  id: string;
  leadId: string;
  leadName: string | null;
  channel: "whatsapp" | "instagram";
  kind: "nudge" | "template" | "task";
  step: number;
  template: string | null;
  note: string | null;
  dueAt: string;
  expiresAt: string | null;
  status: string;
  reason: string | null;
  sentAt: string | null;
}

export interface LeadSettingsView {
  enabled: boolean;
  questions: Record<"event_type" | "event_date" | "place" | "package" | "name", boolean>;
  eventTypes: string[];
  packages: { name: string; price: number | null }[];
  minPackage: number;
  serviceArea: string[];
  noticeDays: number;
  hotScore: number;
  warmScore: number;
  askDecideBy: boolean;
  followUps: boolean;
  templates: string[];
  templateLang: string;
  points: Record<string, number>;
}

export interface InstagramView {
  connected: boolean;
  username: string | null;
  configured: boolean; // the Instagram app keys are set (or demo)
}
