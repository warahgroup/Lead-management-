import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { config } from "./config";
import { getAdminSession, getShopSession, type Session } from "./auth";
import type { Shop } from "./repo";

// Helpers every API route uses: same-origin check for changes, role checks,
// rate limits and JSON body validation.

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) return json({ error: err.message }, err.status);
  if (err instanceof z.ZodError) return json({ error: err.issues[0]?.message ?? "Invalid input" }, 400);
  console.error(err);
  return json({ error: "Something went wrong. Please try again." }, 500);
}

/** Blocks cross-site form posts: the Origin header must match this site. */
export function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) throw new HttpError(403, "Forbidden");
  // Browsers set Sec-Fetch-Site themselves and a page can't fake it.
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") throw new HttpError(403, "Forbidden");
  // Some browsers leave out Origin on same-origin requests: fall back to Referer.
  const origin = req.headers.get("origin") ?? req.headers.get("referer");
  if (!origin) {
    if (site === "same-origin") return;
    throw new HttpError(403, "Forbidden");
  }
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new HttpError(403, "Forbidden");
  }
  const allowed = new Set([host]);
  try {
    allowed.add(new URL(config.appUrl).host);
  } catch {
    /* ignore */
  }
  if (!allowed.has(originHost)) throw new HttpError(403, "Forbidden");
}

// ----- in-memory rate limiter (per server instance) -----
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  if (buckets.size > 10_000) {
    for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
  }
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  b.count++;
  if (b.count > max) throw new HttpError(429, "Too many requests. Please wait a minute and try again.");
}

export function ipOf(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for")?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

export async function requireAdminApi(req: NextRequest): Promise<Session> {
  assertSameOrigin(req);
  const s = await getAdminSession();
  if (!s) throw new HttpError(401, "Please log in again.");
  rateLimit(`admin:${s.sub}`, 300, 60_000);
  return s;
}

export async function requireShopApi(req: NextRequest, opts: { allowPasswordChange?: boolean } = {}): Promise<Shop> {
  assertSameOrigin(req);
  const shop = await getShopSession();
  if (!shop) throw new HttpError(401, "Please log in again.");
  if (shop.must_change_password && !opts.allowPasswordChange) throw new HttpError(403, "Please set a new password first.");
  rateLimit(`shop:${shop.id}`, 120, 60_000);
  return shop;
}

export async function readJson<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 200_000) throw new HttpError(413, "Request too large");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Invalid request");
  }
  return schema.parse(body);
}

export function requireCron(req: NextRequest) {
  const secret = config.cronSecret;
  if (!secret) {
    if (config.demo && !config.isProduction) return;
    throw new HttpError(401, "CRON_SECRET is not set");
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) throw new HttpError(401, "Unauthorized");
}
