import { randomInt } from "node:crypto";
import { z } from "zod";

/** Planning §5.7: 8+ chars, upper, lower, number, symbol. */
export const passwordSchema = z
  .string()
  .min(8, "كلمة المرور 8 أحرف على الأقل")
  .max(72, "كلمة المرور طويلة جدًا")
  .regex(/[A-Z]/, "يجب أن تحتوي على حرف كبير (A-Z)")
  .regex(/[a-z]/, "يجب أن تحتوي على حرف صغير (a-z)")
  .regex(/[0-9]/, "يجب أن تحتوي على رقم")
  .regex(/[^A-Za-z0-9]/, "يجب أن تحتوي على رمز مثل ! أو #");

const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "#@!$%&*?";
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

const pick = (set: string) => set[randomInt(set.length)];

/** Strong initial password (Planning §5.6), cryptographically random, no look-alike characters. */
export function generatePassword(length = 14): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
