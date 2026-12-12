import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";

/**
 * Service-role client: bypasses RLS. Server only, and only for:
 * the Auth Admin API, login protection, and email tokens.
 * Every caller must check the acting user's permission first.
 */
export function createAdminClient(): SupabaseClient {
  return createClient(serverEnv.supabaseUrl, serverEnv.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A throwaway anon client that keeps no session (to check a password without touching cookies). */
export function createStatelessClient(): SupabaseClient {
  return createClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
