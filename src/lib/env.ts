import "server-only";
import { supabaseConfig } from "@/lib/supabase/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const serverEnv = {
  get supabaseUrl() {
    return supabaseConfig.url;
  },
  get supabaseAnonKey() {
    return supabaseConfig.anonKey;
  },
  get serviceRoleKey() {
    return required("SUPABASE_SERVICE_ROLE_KEY");
  },
  get appUrl() {
    return required("APP_URL").replace(/\/$/, "");
  },
};
