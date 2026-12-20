import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "./config";

function key(): Buffer {
  const raw = config.encryptionKey;
  const buf = Buffer.from(raw, "base64");
  if (buf.length === 32) return buf;
  // Accept any other string by hashing it to 32 bytes.
  return crypto.createHash("sha256").update(raw).digest();
}

/** AES-256-GCM. Output: v1.<iv>.<tag>.<data>, all base64url. */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(token: string): string {
  const [v, ivB, tagB, dataB] = token.split(".");
  if (v !== "v1" || !ivB || !tagB || dataB === undefined) throw new Error("Bad encrypted value");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataB, "base64url")), decipher.final()]).toString("utf8");
}

export function decryptOrNull(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    return decrypt(token);
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/** Easy-to-read temporary password, e.g. "maple-7421-river". */
export function generatePassword(): string {
  const words = ["mango", "river", "lotus", "tiger", "maple", "ocean", "cedar", "pearl", "amber", "coral", "ruby", "jasmine", "neem", "kolam", "veena", "thali"];
  const pick = () => words[crypto.randomInt(words.length)];
  return `${pick()}-${crypto.randomInt(1000, 10000)}-${pick()}-${crypto.randomInt(10, 100)}`;
}

export function randomPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}
