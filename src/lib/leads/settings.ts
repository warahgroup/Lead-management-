import { z } from "zod";

// Per-shop lead settings, stored in shops.lead_settings. Anything missing or
// broken falls back to the defaults, so older rows always work.

export const FIELDS = ["event_type", "event_date", "place", "package", "name"] as const;
export type LeadField = (typeof FIELDS)[number];

export const POINT_KEYS = [
  "dateFree",
  "within60Days",
  "packageAtMin",
  "inArea",
  "askedPrice",
  "repliedSameDay",
  "gaveName",
  "dateBooked",
  "outsideArea",
  "noReplyAfterFollowUps",
] as const;
export type PointKey = (typeof POINT_KEYS)[number];

export const POINT_LABELS: Record<PointKey, string> = {
  dateFree: "Event date given and you're free that day",
  within60Days: "Event is within the next 60 days",
  packageAtMin: "Budget or package at or above your minimum",
  inArea: "Place is inside your service area",
  askedPrice: "Asked for price, photos or a visit",
  repliedSameDay: "Replies the same day",
  gaveName: "Gave a name or said who it's for",
  dateBooked: "Date already booked by you",
  outsideArea: "Place is outside your service area",
  noReplyAfterFollowUps: "No reply after 2 follow-ups",
};

export const DEFAULT_POINTS: Record<PointKey, number> = {
  dateFree: 25,
  within60Days: 15,
  packageAtMin: 20,
  inArea: 10,
  askedPrice: 10,
  repliedSameDay: 10,
  gaveName: 10,
  dateBooked: -20,
  outsideArea: -20,
  noReplyAfterFollowUps: -15,
};

export interface PackageOption {
  name: string;
  price: number | null; // starting price in rupees, if the shop wants budgets matched to it
}

export interface LeadSettings {
  enabled: boolean;
  questions: Record<LeadField, boolean>;
  eventTypes: string[];
  packages: PackageOption[];
  minPackage: number; // index into packages; at or above earns packageAtMin
  serviceArea: string[]; // words like "Thanjavur"; empty = any place counts as inside
  noticeDays: number;
  hotScore: number;
  warmScore: number;
  askDecideBy: boolean;
  followUps: boolean;
  templates: string[]; // up to 3 approved WhatsApp marketing template names, in order
  templateLang: string;
  points: Record<PointKey, number>;
}

export function defaultLeadSettings(): LeadSettings {
  return {
    enabled: true,
    questions: { event_type: true, event_date: true, place: true, package: true, name: true },
    eventTypes: ["Wedding", "Reception", "Engagement", "House warming", "Birthday", "Baby shower", "Temple function", "Other"],
    packages: [
      { name: "Basic", price: null },
      { name: "Medium", price: null },
      { name: "Grand", price: null },
    ],
    minPackage: 1,
    serviceArea: [],
    noticeDays: 3,
    hotScore: 70,
    warmScore: 40,
    askDecideBy: true,
    followUps: true,
    templates: [],
    templateLang: "en",
    points: { ...DEFAULT_POINTS },
  };
}

const templateName = z.string().trim().regex(/^[a-z0-9_]{1,512}$/, "Template names use small letters, numbers and _ only.");

export const leadSettingsSchema = z
  .object({
    enabled: z.boolean(),
    questions: z.object(Object.fromEntries(FIELDS.map((f) => [f, z.boolean()])) as Record<LeadField, z.ZodBoolean>),
    eventTypes: z.array(z.string().trim().min(1).max(40)).min(1, "Add at least one event type.").max(20),
    packages: z
      .array(z.object({ name: z.string().trim().min(1).max(40), price: z.number().int().min(0).max(100_000_000).nullable() }))
      .min(1, "Add at least one package.")
      .max(8),
    minPackage: z.number().int().min(0).max(7),
    serviceArea: z.array(z.string().trim().min(2).max(40)).max(30),
    noticeDays: z.number().int().min(0).max(60),
    hotScore: z.number().int().min(1).max(100),
    warmScore: z.number().int().min(0).max(99),
    askDecideBy: z.boolean(),
    followUps: z.boolean(),
    templates: z.array(templateName).max(3),
    templateLang: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, "Template language looks like en or en_US."),
    points: z.object(Object.fromEntries(POINT_KEYS.map((k) => [k, z.number().int().min(-50).max(50)])) as Record<PointKey, z.ZodNumber>),
  })
  .refine((s) => s.warmScore < s.hotScore, { message: "The Warm score must be lower than the Hot score." })
  .refine((s) => s.minPackage < s.packages.length, { message: "Pick the minimum package from your list." });

/** Merges stored JSON over the defaults, field by field. */
export function normalizeLeadSettings(raw: unknown): LeadSettings {
  const d = defaultLeadSettings();
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Partial<LeadSettings>;
  const merged: LeadSettings = {
    ...d,
    ...r,
    questions: { ...d.questions, ...(r.questions ?? {}) },
    points: { ...d.points, ...(r.points ?? {}) },
  } as LeadSettings;
  const parsed = leadSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : d;
}
