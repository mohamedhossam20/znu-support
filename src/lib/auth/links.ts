import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverEnv } from "@/lib/env";
import { newToken, TOKEN_TTL, type TokenPurpose } from "@/lib/auth/tokens";
import { sendEmailChangeEmail, sendResetEmail, sendVerificationEmail, sendWelcomeEmail } from "@/lib/email/mailer";

const PAGE: Record<TokenPurpose, string> = {
  verify_email: "/verify-email",
  reset_password: "/reset-password",
  change_email: "/confirm-email",
};

const SENDERS: Record<TokenPurpose, (to: string, url: string) => Promise<void>> = {
  verify_email: sendVerificationEmail,
  reset_password: sendResetEmail,
  change_email: sendEmailChangeEmail,
};

/**
 * Issues a single-use link (older links of the same kind stop working) and emails it.
 * Returns "throttled" if one was sent in the last 60 seconds.
 */
export async function sendAuthLink(
  purpose: TokenPurpose,
  userId: string,
  to: string,
  newEmail?: string,
): Promise<"sent" | "throttled"> {
  const { token, hash } = newToken();
  const admin = createAdminClient();
  const { data: issued, error } = await admin.rpc("issue_auth_token", {
    p_user: userId,
    p_purpose: purpose,
    p_hash: hash,
    p_ttl: TOKEN_TTL[purpose],
    p_new_email: newEmail ?? null,
  });
  if (error) throw error;
  if (!issued) return "throttled";

  await SENDERS[purpose](to, `${serverEnv.appUrl}${PAGE[purpose]}?token=${encodeURIComponent(token)}`);
  return "sent";
}

/**
 * For an account created by an Excel import (IMP-05): a password link valid for 24 hours, in a
 * welcome email. Opening it verifies the mailbox and sets the user's own password.
 */
export async function sendWelcomeLink(userId: string, to: string): Promise<"sent" | "throttled"> {
  const { token, hash } = newToken();
  const admin = createAdminClient();
  const { data: issued, error } = await admin.rpc("issue_auth_token", {
    p_user: userId,
    p_purpose: "reset_password",
    p_hash: hash,
    p_ttl: "24 hours",
    p_new_email: null,
  });
  if (error) throw error;
  if (!issued) return "throttled";
  await sendWelcomeEmail(to, `${serverEnv.appUrl}${PAGE.reset_password}?token=${encodeURIComponent(token)}`);
  return "sent";
}
