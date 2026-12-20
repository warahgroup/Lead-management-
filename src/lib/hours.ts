// Business hours and India-time helpers. India has no daylight saving, so a
// fixed +05:30 offset is exact.

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

export interface DayHours {
  closed: boolean;
  open: string; // "09:00"
  close: string; // "21:00"; may be earlier than open for overnight hours
}

export type BusinessHours = Record<Day, DayHours>;

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export function defaultBusinessHours(): BusinessHours {
  const h = {} as BusinessHours;
  for (const d of DAYS) h[d] = { closed: false, open: "09:00", close: "21:00" };
  return h;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime(t: string): boolean {
  return TIME_RE.test(t);
}

/** Fills gaps with defaults so older or partial data is always usable. */
export function normalizeHours(raw: unknown): BusinessHours {
  const base = defaultBusinessHours();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, Partial<DayHours>>;
  for (const d of DAYS) {
    const v = r[d];
    if (!v) continue;
    base[d] = {
      closed: Boolean(v.closed),
      open: typeof v.open === "string" && isValidTime(v.open) ? v.open : base[d].open,
      close: typeof v.close === "string" && isValidTime(v.close) ? v.close : base[d].close,
    };
  }
  return base;
}

function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

/** India-local parts of a moment. */
export function istParts(now: Date): { day: Day; minutes: number; date: string } {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const jsDay = ist.getUTCDay(); // 0 = Sunday
  const day = DAYS[(jsDay + 6) % 7];
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const date = ist.toISOString().slice(0, 10);
  return { day, minutes, date };
}

/** India date (YYYY-MM-DD) for a moment; the daily limit resets at India midnight. */
export function istDate(now: Date): string {
  return istParts(now).date;
}

/** First day of the India month, as YYYY-MM-01. */
export function istMonthStart(now: Date): string {
  return istDate(now).slice(0, 8) + "01";
}

function prevDay(d: Day): Day {
  return DAYS[(DAYS.indexOf(d) + 6) % 7];
}

export function isOpen(hours: BusinessHours, now: Date): boolean {
  const { day, minutes } = istParts(now);
  const today = hours[day];
  if (!today.closed) {
    const o = toMinutes(today.open);
    const c = toMinutes(today.close);
    if (o === c) return true; // open all day
    if (o < c && minutes >= o && minutes < c) return true;
    if (o > c && minutes >= o) return true; // overnight, before midnight
  }
  // Overnight hours that started yesterday.
  const y = hours[prevDay(day)];
  if (!y.closed) {
    const o = toMinutes(y.open);
    const c = toMinutes(y.close);
    if (o > c && minutes < c) return true;
  }
  return false;
}

/**
 * The moment the current closed spell began (the last open-to-closed change),
 * looking back up to 8 days in 5-minute steps. Used so the "we're closed"
 * line goes out once per closed spell, not on every message.
 */
export function closedSince(hours: BusinessHours, now: Date): Date {
  const step = 5 * 60 * 1000;
  const start = Math.floor(now.getTime() / step) * step;
  for (let t = start; t > now.getTime() - 8 * 24 * 3600 * 1000; t -= step) {
    if (isOpen(hours, new Date(t - step))) return new Date(t);
  }
  return new Date(now.getTime() - 8 * 24 * 3600 * 1000);
}

export function alwaysClosed(hours: BusinessHours): boolean {
  return DAYS.every((d) => hours[d].closed);
}
