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
  get smtp() {
    return {
      host: required("SMTP_HOST"),
      port: Number(required("SMTP_PORT")),
      secure: process.env.SMTP_SECURE === "true",
      user: process.env.SMTP_USER || undefined,
      password: process.env.SMTP_PASSWORD || undefined,
      from: required("MAIL_FROM"),
    };
  },
};
