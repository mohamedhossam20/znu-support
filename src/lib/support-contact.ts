import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SupportContact = { name: string; phone: string };

/** Whom to contact for a new password (USR-02), or null until the Super Admin sets it. */
export async function readSupportContact(client: SupabaseClient): Promise<SupportContact | null> {
  const { data } = await client.from("system_settings").select("value").eq("key", "support_contact").maybeSingle();
  const value = data?.value as Partial<SupportContact> | null | undefined;
  return value?.name && value.phone ? { name: value.name, phone: value.phone } : null;
}
