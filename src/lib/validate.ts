import { z } from "zod";
import { DAYS, isValidTime } from "./hours";
import { LIMITS } from "./config";

export const loginIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,39}$/, "Login ID: 3-40 letters, numbers, dots, dashes or underscores.");

export const passwordSchema = z.string().min(10, "Password must be at least 10 characters.").max(200);

/** Indian mobile numbers: 10 digits get +91 added. Stored as digits only. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export const phoneSchema = z
  .string()
  .trim()
  .max(20)
  .transform((v, ctx) => {
    if (v === "") return null;
    const n = normalizePhone(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "Enter a valid WhatsApp number, like 98765 43210." });
      return z.NEVER;
    }
    return n;
  });

export const qaSchema = z
  .array(z.object({ q: z.string().trim().min(1).max(300), a: z.string().trim().min(1).max(1000) }))
  .max(LIMITS.maxQaItems);

export const masterPromptSchema = z.string().max(LIMITS.maxPromptChars, "The master prompt is too long.");

const dayHours = z.object({
  closed: z.boolean(),
  open: z.string().refine(isValidTime, "Use times like 09:00"),
  close: z.string().refine(isValidTime, "Use times like 21:00"),
});

export const hoursSchema = z.object(Object.fromEntries(DAYS.map((d) => [d, dayHours])) as Record<(typeof DAYS)[number], typeof dayHours>);

export const uuidSchema = z.string().uuid();
