import { createHash, randomBytes } from "node:crypto";

export type TokenPurpose = "verify_email" | "reset_password" | "change_email";

/** Link lifetimes: verification 24h (decision Q3), reset 15 min (§5.10), email change 24h. */
export const TOKEN_TTL: Record<TokenPurpose, string> = {
  verify_email: "24 hours",
  reset_password: "15 minutes",
  change_email: "24 hours",
};

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
