"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { realtimeTokenAction } from "@/lib/notifications/actions";

/** Where the browser reaches Supabase, passed down from the server at run time. */
export type RealtimeConfig = { url: string; anonKey: string };

let client: SupabaseClient | null = null;

/**
 * Browser client for Realtime only (the user's own session; RLS applies). Writes go through
 * server actions. It holds no session of its own: each time Realtime connects or its token
 * nears expiry it asks the server for the current one, so supabase.auth is not used here.
 */
export function browserClient({ url, anonKey }: RealtimeConfig): SupabaseClient {
  client ??= createClient(url, anonKey, {
    accessToken: async () => (await realtimeTokenAction()) ?? anonKey,
  });
  return client;
}
