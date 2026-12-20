import { istDate } from "../hours";
import type { Lang } from "../bot/language";
import { daysBetween, parseDate, prettyDate, testDate, type DateStatus } from "./dates";
import { dateLine, hotLine, questionLine } from "./lines";
import { FIELDS, type LeadField, type LeadSettings, type PointKey } from "./settings";

// Lead qualification with no AI needed: pulls card fields out of each customer
// message, runs the date test, scores the lead and picks the next question.
// When the AI key is set, AI-read fields are merged in (see engine.ts), but the
// date test, scoring and every limit stay here, in code.

export type AskField = LeadField | "decide_by";

export interface Reason {
  key: PointKey;
  points: number;
  text: string;
}

export interface LeadDetails {
  name?: string;
  nameGiven?: boolean; // typed by the customer (not only their WhatsApp profile name)
  forWhom?: string;
  place?: string;
  package?: string;
  budget?: number;
  summary?: string;
  aiSummary?: string;
}

export interface LeadSignals {
  askedPrice?: boolean;
  repliedSameDay?: boolean;
  followUpsUnanswered?: number;
  dateTries?: number;
  wantsCall?: boolean;
}

export interface LeadState {
  eventType: string | null;
  eventDate: string | null;
  dateStatus: DateStatus | "unknown";
  decideBy: string | null;
  details: LeadDetails;
  lastAsked: AskField | null;
  asked: Partial<Record<AskField, number>>;
  signals: LeadSignals;
  lang: Lang;
}

export function emptyLead(lang: Lang = "en"): LeadState {
  return { eventType: null, eventDate: null, dateStatus: "unknown", decideBy: null, details: {}, lastAsked: null, asked: {}, signals: {}, lang };
}

/** Fields read from one message, by rules or by the AI. */
export interface Extracted {
  eventType?: string;
  eventDate?: string; // YYYY-MM-DD
  decideBy?: string;
  place?: string;
  package?: string;
  budget?: number;
  name?: string;
  forWhom?: string;
  askedPrice?: boolean;
  wantsCall?: boolean;
}

const EVENT_SYNONYMS: [RegExp, string][] = [
  [/\b(wedding|marriage|kalyanam|kalyana|kalyaanam|thirumanam|muhurtham|muhurtam|கல்யாணம்|திருமணம்)\b/i, "Wedding"],
  [/\b(reception|varaverpu|வரவேற்பு)\b/i, "Reception"],
  [/\b(engagement|nichayathartham|nichayam|nichaya|niscayathartham|நிச்சயதார்த்தம்)\b/i, "Engagement"],
  [/\b(house ?warming|griha ?pravesam|grahapravesam|gruhapravesam|puthu veedu|pudhu veedu|கிரகப்பிரவேசம்)\b/i, "House warming"],
  [/\b(birthday|b'?day|bday|pirandhanaal|piranthanal|பிறந்தநாள்)\b/i, "Birthday"],
  [/\b(baby shower|valaikappu|valaikaapu|seemantham|seemandham|வளைகாப்பு)\b/i, "Baby shower"],
  [/\b(puberty|manjal neerattu|manjal neeratu|ear piercing|kaathu kuthu|naming ceremony|peyar soottu)\b/i, "Family function"],
  [/\b(temple|kovil|koil|festival|thiruvizha|kumbabishekam|கோவில்)\b/i, "Temple function"],
  [/\b(anniversary)\b/i, "Anniversary"],
  [/\b(car decoration|car deco)\b/i, "Car decoration"],
  [/\b(corporate|office|shop opening|inauguration|launch)\b/i, "Opening or corporate"],
];

const PLACE_WORDS = /\b([a-z][a-z.'-]*(?:\s+[a-z][a-z.'-]*){0,2}\s+(?:mahal|mandapam|mandabam|marriage hall|kalyana mandapam|hall|hotel|resort|temple|kovil|church|mosque|convention centre|convention center|auditorium|garden))\b/i;
const HALL_WORDS = /\b(mahal|mandapam|mandabam|hall|hotel|resort|temple|kovil|church|mosque|auditorium|garden|convention)\b/i;
const NOT_AN_ANSWER = /^(ok|okay|k|yes|no|yeah|sari|seri|hmm+|hi|hello|thanks?|thank you|nandri|why|what|enna|illa|ama|aama|sure|fine)$/i;

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function matchEventType(text: string, settings: LeadSettings): string | undefined {
  const lower = text.toLowerCase();
  // The shop's own words first ("Bridal makeup", "Car decoration").
  for (const t of settings.eventTypes) {
    if (t.toLowerCase() !== "other" && lower.includes(t.toLowerCase())) return t;
  }
  for (const [re, name] of EVENT_SYNONYMS) {
    if (re.test(text)) {
      const own = settings.eventTypes.find((t) => t.toLowerCase() === name.toLowerCase());
      return own ?? name;
    }
  }
  return undefined;
}

export function parseBudget(text: string): number | undefined {
  const t = text.toLowerCase().replace(/,/g, "");
  const m = /(?:rs\.?|₹|inr|rupees?)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakhs?|l)?\b/.exec(t);
  if (!m) return undefined;
  let n = Number(m[1]);
  const unit = m[2];
  if (unit === "k" || unit === "thousand") n *= 1000;
  else if (unit && unit.startsWith("l")) n *= 100_000;
  if (!Number.isFinite(n) || n < 500 || n > 100_000_000) return undefined;
  return Math.round(n);
}

function packageForBudget(budget: number, settings: LeadSettings): string | undefined {
  let best: string | undefined;
  for (const p of settings.packages) if (p.price !== null && p.price <= budget) best = p.name;
  return best;
}

/** Reads card fields from a message with fixed rules. */
export function extractByRules(text: string, state: LeadState, settings: LeadSettings, now: Date): Extracted {
  const out: Extracted = {};
  const today = istDate(now);
  const t = text.trim();
  const lower = t.toLowerCase();
  const asked = state.lastAsked;

  out.eventType = matchEventType(t, settings);

  const date = parseDate(t, today, { loose: asked === "event_date" || asked === "decide_by" });
  if (date) {
    if (asked === "decide_by" && state.eventDate) out.decideBy = date;
    else out.eventDate = date;
  }

  // Place
  for (const area of settings.serviceArea) {
    if (new RegExp(`\\b${area.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)) {
      out.place = area;
      break;
    }
  }
  const pm = PLACE_WORDS.exec(t);
  if (pm) {
    const hall = titleCase(pm[1].replace(/^(at|in|near|the)\s+/i, ""));
    // "Sri Kalyana Mahal, Thanjavur": keep the area too, so the area check works.
    out.place = out.place && !hall.toLowerCase().includes(out.place.toLowerCase()) ? `${hall}, ${out.place}` : hall;
  }
  if (!out.place && asked === "place" && !out.eventDate && !out.eventType) {
    const answer = t.replace(/^(at|in|near|the|hall|area)\s+/i, "").replace(/[.!?]+$/, "").trim();
    if (answer.length >= 2 && answer.length <= 60 && /[a-z\u0B80-\u0BFF]/i.test(answer) && !NOT_AN_ANSWER.test(answer)) {
      out.place = /[\u0B80-\u0BFF]/.test(answer) ? answer : titleCase(answer);
    }
  }

  // Package or budget
  for (const p of settings.packages) {
    if (new RegExp(`\\b${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t)) out.package = p.name;
  }
  if (asked === "package" || /\b(budget|rs\.?|₹|inr|rupees?|\d+\s*k|lakhs?)\b/i.test(t) || /₹/.test(t)) {
    const b = parseBudget(t);
    if (b && !(out.eventDate && /\d{1,2}[/.-]\d{1,2}/.test(t))) {
      out.budget = b;
      if (!out.package) out.package = packageForBudget(b, settings);
    }
  }

  // Name
  const nm = /\b(?:my name is|name is|en per(?:u)?|en peyar|this is)\s+([a-z\u0B80-\u0BFF]{2,20}(?:\s+[a-z]{1,20})?)/i.exec(t);
  if (nm) out.name = titleCase(nm[1]);
  else if (asked === "name") {
    const answer = t.replace(/^(i am|i'm|im|naan|nan|name)\s+/i, "").replace(/[.!?]+$/, "").trim();
    const words = answer.split(/\s+/);
    if (words.length <= 3 && /^[a-z\u0B80-\u0BFF .]{2,40}$/i.test(answer) && !NOT_AN_ANSWER.test(answer)) {
      out.name = /[\u0B80-\u0BFF]/.test(answer) ? answer : titleCase(answer);
    }
  }
  const fw = /\bfor (?:my )?(daughter|son|sister|brother|friend|mother|father|amma|appa|cousin|wife|husband|niece|nephew)\b/i.exec(t);
  if (fw) out.forWhom = fw[1].toLowerCase();

  if (/\b(price|prices|rate|rates|cost|charges?|evlo|evvalavu|yevlo|photos?|samples?|designs?|visit|address|location|kadaiku|catalog(?:ue)?|brochure)\b/i.test(lower)) {
    out.askedPrice = true;
  }
  if (/\b(call me|call pannunga|phone pannunga|call panna|contact me)\b/i.test(lower)) out.wantsCall = true;
  return out;
}

export interface TurnResult {
  state: LeadState;
  texts: string[]; // to send after the bot's answer, usually one line
  becameHot: boolean;
  rush: boolean;
  dateChecked: { date: string; status: DateStatus } | null;
}

/** Merges new fields into the lead and runs the date test on a new date. */
export function applyExtracted(
  prev: LeadState,
  ex: Extracted,
  settings: LeadSettings,
  now: Date,
  booked: Set<string>,
): { state: LeadState; dateLine: string | null; dateChecked: TurnResult["dateChecked"] } {
  const s: LeadState = { ...prev, details: { ...prev.details }, signals: { ...prev.signals }, asked: { ...prev.asked } };
  if (ex.eventType) s.eventType = ex.eventType;
  if (ex.place) s.details.place = ex.place.slice(0, 80);
  if (ex.package) s.details.package = ex.package;
  if (ex.budget) s.details.budget = ex.budget;
  if (ex.name) {
    s.details.name = ex.name.slice(0, 40);
    s.details.nameGiven = true;
  }
  if (ex.forWhom) s.details.forWhom = ex.forWhom;
  if (ex.askedPrice) s.signals.askedPrice = true;
  if (ex.wantsCall) s.signals.wantsCall = true;
  if (ex.decideBy && daysBetween(istDate(now), ex.decideBy) >= 0) s.decideBy = ex.decideBy;

  let line: string | null = null;
  let checked: TurnResult["dateChecked"] = null;
  if (ex.eventDate && ex.eventDate !== prev.eventDate) {
    const test = testDate(ex.eventDate, now, booked, settings.noticeDays);
    checked = { date: ex.eventDate, status: test.status };
    const pretty = prettyDate(ex.eventDate, now);
    if (test.status === "invalid") {
      s.signals.dateTries = (s.signals.dateTries ?? 0) + 1;
      if (s.signals.dateTries < 2) line = dateLine("invalid", s.lang, pretty, []);
    } else {
      s.eventDate = ex.eventDate;
      s.dateStatus = test.status;
      line = dateLine(test.status, s.lang, pretty, test.alternatives.map((d) => prettyDate(d, now)));
    }
  }
  return { state: s, dateLine: line, dateChecked: checked };
}

export interface Score {
  score: number;
  temperature: "hot" | "warm" | "cold";
  reasons: Reason[];
}

export function scoreLead(s: LeadState, settings: LeadSettings, now: Date): Score {
  const p = settings.points;
  const reasons: Reason[] = [];
  const add = (key: PointKey, text: string) => {
    if (p[key] !== 0) reasons.push({ key, points: p[key], text });
  };
  const today = istDate(now);
  if (s.eventDate && s.dateStatus !== "invalid") {
    const pretty = prettyDate(s.eventDate, now);
    if (s.dateStatus === "booked") add("dateBooked", `${pretty} is already booked`);
    else if (s.dateStatus === "free") add("dateFree", `${pretty} is free`);
    const ahead = daysBetween(today, s.eventDate);
    if (ahead >= 0 && ahead <= 60) add("within60Days", `Event in ${ahead} day${ahead === 1 ? "" : "s"}`);
  }
  const pkgIndex = s.details.package ? settings.packages.findIndex((x) => x.name === s.details.package) : -1;
  if (pkgIndex >= settings.minPackage) add("packageAtMin", `${s.details.package} package`);
  if (s.details.place) {
    if (settings.serviceArea.length === 0) add("inArea", `Place: ${s.details.place}`);
    else if (inServiceArea(s.details.place, settings)) add("inArea", `${s.details.place} is in your area`);
    // A hall name alone doesn't say the town, so it neither adds nor takes away points.
    else if (!HALL_WORDS.test(s.details.place)) add("outsideArea", `${s.details.place} may be outside your area`);
  }
  if (s.signals.askedPrice) add("askedPrice", "Asked for price, photos or a visit");
  if (s.signals.repliedSameDay) add("repliedSameDay", "Replies the same day");
  if (s.details.nameGiven || s.details.forWhom) add("gaveName", s.details.nameGiven ? "Gave their name" : `It's for their ${s.details.forWhom}`);
  if ((s.signals.followUpsUnanswered ?? 0) >= 2) add("noReplyAfterFollowUps", "No reply after 2 follow-ups");

  const score = Math.max(0, Math.min(100, reasons.reduce((sum, r) => sum + r.points, 0)));
  const temperature = score >= settings.hotScore || s.signals.wantsCall ? "hot" : score >= settings.warmScore ? "warm" : "cold";
  return { score, temperature, reasons };
}

export function inServiceArea(place: string, settings: LeadSettings): boolean {
  const p = place.toLowerCase();
  return settings.serviceArea.some((a) => p.includes(a.toLowerCase()) || a.toLowerCase().includes(p));
}

function missing(s: LeadState, f: LeadField, settings: LeadSettings): boolean {
  switch (f) {
    case "event_type":
      return !s.eventType;
    case "event_date":
      return !s.eventDate && (s.signals.dateTries ?? 0) < 2;
    case "place":
      return !s.details.place;
    case "package":
      return !s.details.package && !s.details.budget && settings.packages.length > 0;
    case "name":
      return !s.details.name;
  }
}

const MAX_QUESTIONS = 6;

/** The next question to ask, or null when the card is full enough. */
export function nextQuestion(s: LeadState, settings: LeadSettings, now: Date): AskField | null {
  const total = Object.values(s.asked).reduce((a, b) => a + (b ?? 0), 0);
  if (total >= MAX_QUESTIONS) return null;
  for (const f of FIELDS) {
    if (!settings.questions[f] || !missing(s, f, settings)) continue;
    if ((s.asked[f] ?? 0) >= 2) continue;
    // Don't ask the same thing twice in a row.
    if (s.lastAsked === f && (s.asked[f] ?? 0) >= 1) continue;
    return f;
  }
  if (
    settings.askDecideBy &&
    s.eventDate &&
    !s.decideBy &&
    (s.asked.decide_by ?? 0) < 1 &&
    daysBetween(istDate(now), s.eventDate) > 30
  ) {
    return "decide_by";
  }
  return null;
}

/** A short summary of the card, at most 3 lines, with no chat text in it. */
export function buildSummary(s: LeadState, now: Date): string {
  const lines: string[] = [];
  const what = s.eventType ?? "Enquiry";
  const when = s.eventDate ? ` on ${prettyDate(s.eventDate, now)}` : "";
  const where = s.details.place ? ` at ${s.details.place}` : "";
  const forWhom = s.details.forWhom ? ` for their ${s.details.forWhom}` : "";
  lines.push(`${what}${forWhom}${when}${where}.`);
  const money: string[] = [];
  if (s.details.package) money.push(`${s.details.package} package`);
  if (s.details.budget) money.push(`budget about ₹${s.details.budget.toLocaleString("en-IN")}`);
  if (money.length) lines.push(`${money.join(", ")[0].toUpperCase()}${money.join(", ").slice(1)}.`);
  const notes: string[] = [];
  if (s.dateStatus === "booked") notes.push("their date is already booked");
  if (s.dateStatus === "rush") notes.push("short notice");
  if (s.signals.askedPrice) notes.push("asked for price or photos");
  if (s.signals.wantsCall) notes.push("wants a call");
  if (s.decideBy) notes.push(`deciding by ${prettyDate(s.decideBy, now)}`);
  if (notes.length) lines.push(`${notes.join(", ")[0].toUpperCase()}${notes.join(", ").slice(1)}.`);
  return lines.slice(0, 3).join("\n");
}

/**
 * One customer message through qualification. `allowQuestion` is false when
 * the bot handed the chat to the shop, so it doesn't ask anything on top.
 */
export function qualifyTurn(
  prev: LeadState,
  ex: Extracted,
  settings: LeadSettings,
  now: Date,
  booked: Set<string>,
  opts: { allowQuestion: boolean; wasHot: boolean },
): TurnResult {
  const { state, dateLine: dl, dateChecked } = applyExtracted(prev, ex, settings, now, booked);
  const sc = scoreLead(state, settings, now);
  const becameHot = sc.temperature === "hot" && !opts.wasHot;
  const rush = dateChecked?.status === "rush";
  const parts: string[] = [];
  if (dl) parts.push(dl);

  let ask: AskField | null = null;
  if (becameHot) {
    parts.push(hotLine(state.lang));
  } else if (opts.allowQuestion && !opts.wasHot && !rush) {
    ask = dateChecked?.status === "invalid" && (state.signals.dateTries ?? 0) < 2 ? null : nextQuestion(state, settings, now);
    if (ask) {
      parts.push(questionLine(ask, state.lang, { eventTypes: settings.eventTypes, packages: settings.packages.map((p) => p.name) }));
      state.asked[ask] = (state.asked[ask] ?? 0) + 1;
    }
  }
  if (dateChecked?.status === "invalid" && (state.signals.dateTries ?? 0) < 2) {
    state.lastAsked = "event_date";
    state.asked.event_date = (state.asked.event_date ?? 0) + 1;
  } else {
    state.lastAsked = ask;
  }
  state.details.summary = buildSummary(state, now);
  return { state, texts: parts.length ? [parts.join(" ")] : [], becameHot, rush, dateChecked };
}

/**
 * True when a message reads as the answer to the bot's own lead question
 * ("14 feb", "Kalyana Mahal"), so it goes to the lead flow and not to the AI
 * as a new question.
 */
export function looksLikeAnswer(text: string, state: LeadState, settings: LeadSettings, now: Date): boolean {
  const asked = state.lastAsked;
  if (!asked) return false;
  const ex = extractByRules(text, state, settings, now);
  const filled =
    (asked === "event_type" && ex.eventType) ||
    (asked === "event_date" && ex.eventDate) ||
    (asked === "decide_by" && (ex.decideBy || ex.eventDate)) ||
    (asked === "place" && ex.place) ||
    (asked === "package" && (ex.package || ex.budget)) ||
    (asked === "name" && ex.name);
  if (filled) return true;
  // Short replies with no question in them are answers too (the AI reads them when its key is set).
  return !/[?]/.test(text) && text.split(/\s+/).length <= 4 && !/\b(price|rate|evlo|photo|sample|brochure|address|timing)/i.test(text);
}
