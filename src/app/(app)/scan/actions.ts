"use server";

import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { tokenFromQr } from "@/lib/qr-code";

/**
 * The place behind a scanned code. A wrong, archived or unknown code gives the same null,
 * so codes cannot be probed (SECURITY_PLAN T4, test T14).
 */
export async function resolveQrAction(text: string): Promise<{ locationId: string | null }> {
  await requireRole("reporter", "super_admin");
  const token = typeof text === "string" ? tokenFromQr(text) : null;
  if (!token) return { locationId: null };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("resolve_qr", { p_token: token }).maybeSingle<{ location_id: string }>();
  if (error) throw new Error("resolve_qr failed");
  return { locationId: data?.location_id ?? null };
}
