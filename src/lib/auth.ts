import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { config } from "./config";
import { getDb } from "./db";
import { hashPassword, verifyPassword } from "./crypto";
import { getShop, type Shop } from "./repo";

export type Role = "admin" | "shop";

export interface Session {
  sub: string; // admin id or shop id
  role: Role;
  ver: number;
}

const COOKIE = "wa_session";
const MAX_AGE = 60 * 60 * 24 * 7; // 7 days

function secret() {
  return new TextEncoder().encode(config.sessionSecret);
}

export async function createSessionToken(s: Session): Promise<string> {
  return new SignJWT({ role: s.role, ver: s.ver })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(s.sub)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
}

export async function readSessionToken(token: string | undefined): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ["HS256"] });
    if (typeof payload.sub !== "string" || (payload.role !== "admin" && payload.role !== "shop")) return null;
    return { sub: payload.sub, role: payload.role, ver: Number(payload.ver) || 1 };
  } catch {
    return null;
  }
}

export async function setSessionCookie(s: Session): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, await createSessionToken(s), {
    httpOnly: true,
    secure: config.isProduction && !config.appUrl.startsWith("http://localhost"),
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE);
}

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return readSessionToken(jar.get(COOKIE)?.value);
}

export async function getAdminSession(): Promise<Session | null> {
  const s = await getSession();
  if (!s || s.role !== "admin") return null;
  const db = await getDb();
  const r = await db.query("select id from admins where id = $1", [s.sub]);
  return r.rows.length ? s : null;
}

/** The signed-in shop, or null. A password reset by admin ends old sessions. */
export async function getShopSession(): Promise<Shop | null> {
  const s = await getSession();
  if (!s || s.role !== "shop") return null;
  const shop = await getShop(s.sub);
  if (!shop || shop.session_version !== s.ver) return null;
  return shop;
}

// ----- page guards -----

export async function requireAdminPage(): Promise<Session> {
  const s = await getAdminSession();
  if (!s) redirect("/admin/login");
  return s;
}

export async function requireShopPage(opts: { allowPasswordChange?: boolean } = {}): Promise<Shop> {
  const shop = await getShopSession();
  if (!shop) redirect("/login");
  if (shop.must_change_password && !opts.allowPasswordChange) redirect("/shop/password");
  return shop;
}

// ----- login checks with lockout -----

const WINDOW_MIN = 15;
const MAX_FAILS = 5;

export async function tooManyFailures(loginKey: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from login_attempts where login_key = $1 and success = false and created_at > $2",
    [loginKey, new Date(Date.now() - WINDOW_MIN * 60 * 1000)],
  );
  return (r.rows[0]?.n ?? 0) >= MAX_FAILS;
}

export async function recordAttempt(loginKey: string, success: boolean): Promise<void> {
  const db = await getDb();
  await db.query("insert into login_attempts (login_key, success) values ($1, $2)", [loginKey, success]);
  if (success) await db.query("delete from login_attempts where login_key = $1 and success = false", [loginKey]);
}

// A throwaway hash so a wrong login id takes as long as a wrong password.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword("not-a-real-password-" + Math.random());
  return dummyHash;
}

export async function checkAdminLogin(loginId: string, password: string): Promise<string | null> {
  const db = await getDb();
  const r = await db.query<{ id: string; password_hash: string }>("select id, password_hash from admins where login_id = $1", [loginId]);
  const row = r.rows[0];
  const ok = await verifyPassword(password, row?.password_hash ?? (await getDummyHash()));
  return row && ok ? row.id : null;
}

export async function checkShopLogin(loginId: string, password: string): Promise<{ id: string; ver: number } | null> {
  const db = await getDb();
  const r = await db.query<{ id: string; password_hash: string; session_version: number }>(
    "select id, password_hash, session_version from shops where login_id = $1",
    [loginId],
  );
  const row = r.rows[0];
  const ok = await verifyPassword(password, row?.password_hash ?? (await getDummyHash()));
  return row && ok ? { id: row.id, ver: row.session_version } : null;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}
