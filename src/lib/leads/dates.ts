import { istDate } from "../hours";

// The "date test": read the event date the customer gives, check it is real,
// in the future, not too far away, outside the shop's notice period and free.
// All dates are India dates as YYYY-MM-DD.

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, febr: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
};

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4,
  thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
  // Tanglish day names
  nyayiru: 0, gnayiru: 0, thingal: 1, sevvai: 2, budhan: 3, puthan: 3, vyazhan: 4, viyazhan: 4, velli: 5, sani: 6,
};

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

function valid(y: number, m: number, d: number): string | null {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const iso = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const back = new Date(`${iso}T00:00:00Z`);
  return back.getUTCMonth() + 1 === m && back.getUTCDate() === d ? iso : null;
}

/** A day and month with no year: this year, or next year if that day has passed. */
function nextOccurrence(today: string, m: number, d: number, year?: number): string | null {
  if (year !== undefined) return valid(year < 100 ? 2000 + year : year, m, d);
  const y = Number(today.slice(0, 4));
  const thisYear = valid(y, m, d);
  if (thisYear && thisYear >= today) return thisYear;
  return valid(y + 1, m, d);
}

/**
 * Finds one date in a message. Understands "14 Feb", "14th February 2027", "Feb 14",
 * "14/2", "14-02-2027", "2027-02-14", "today", "tomorrow", "naalai", "next Sunday",
 * "this saturday". Bare words like "Sunday" or "today" count only when `loose`
 * (the bot has just asked for the date). Returns null when there is no clear date.
 */
export function parseDate(text: string, today: string, opts: { loose?: boolean } = {}): string | null {
  const t = text.toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1");

  let m = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/.exec(t);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));

  m = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?\b/.exec(t);
  if (m && (m[3] || opts.loose || /\b(date|on)\b/.test(t))) {
    // India writes day first. Without a year, "2-3" could be a count, so only
    // when the bot asked for the date or the message says "date".
    return nextOccurrence(today, Number(m[2]), Number(m[1]), m[3] ? Number(m[3]) : undefined);
  }

  const monthNames = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
  m = new RegExp(`\\b(\\d{1,2})\\s*(?:of\\s+)?(${monthNames})\\b[,\\s]*(\\d{4})?`).exec(t);
  if (m) return nextOccurrence(today, MONTHS[m[2]], Number(m[1]), m[3] ? Number(m[3]) : undefined);
  m = new RegExp(`\\b(${monthNames})\\s+(\\d{1,2})\\b[,\\s]*(\\d{4})?`).exec(t);
  if (m) return nextOccurrence(today, MONTHS[m[1]], Number(m[2]), m[3] ? Number(m[3]) : undefined);

  if (opts.loose || /\b(function|event|wedding|marriage|kalyanam|party|on)\b/.test(t)) {
    if (/\b(day after tomorrow|nalanniku|naalanniku)\b/.test(t)) return addDays(today, 2);
    if (/\b(today|inniku|innaiku|indru)\b/.test(t)) return today;
    if (/\b(tomorrow|tmrw|tmr|naalaiku|naalai|nalaiku|nalai)\b/.test(t)) return addDays(today, 1);
  }

  const dayNames = Object.keys(WEEKDAYS).sort((a, b) => b.length - a.length).join("|");
  m = new RegExp(`\\b(next|this|coming|varra|vara|adutha|on)?\\s*(${dayNames})(?:kizhamai|kilamai)?\\b`).exec(t);
  if (m && (m[1] || opts.loose)) {
    const want = WEEKDAYS[m[2]];
    const diff = (want - weekday(today) + 7) % 7 || 7; // the coming one
    return addDays(today, diff);
  }
  return null;
}

export type DateStatus = "free" | "booked" | "rush" | "invalid";

export interface DateTest {
  status: DateStatus;
  alternatives: string[]; // two nearest free dates, when booked
}

/** Runs the date test for an event date. */
export function testDate(date: string, now: Date, booked: Set<string>, noticeDays: number): DateTest {
  const today = istDate(now);
  const ahead = daysBetween(today, date);
  if (ahead < 0 || ahead > 548) return { status: "invalid", alternatives: [] };
  if (booked.has(date)) return { status: "booked", alternatives: nearestFree(date, today, booked, noticeDays) };
  if (ahead < noticeDays) return { status: "rush", alternatives: [] };
  return { status: "free", alternatives: [] };
}

/** The two free dates closest to the wanted one, never inside the notice period. */
export function nearestFree(date: string, today: string, booked: Set<string>, noticeDays: number): string[] {
  const out: string[] = [];
  for (let step = 1; step <= 60 && out.length < 2; step++) {
    for (const d of [addDays(date, -step), addDays(date, step)]) {
      if (out.length >= 2) break;
      if (daysBetween(today, d) < noticeDays || booked.has(d)) continue;
      out.push(d);
    }
  }
  return out.sort();
}

/** "Sat, 14 Feb" (adds the year when it isn't this year). */
export function prettyDate(iso: string, now = new Date()): string {
  const d = new Date(`${iso}T00:00:00Z`);
  const sameYear = iso.slice(0, 4) === istDate(now).slice(0, 4);
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}
