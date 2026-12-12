import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isRole, type AppRole } from "@/lib/roles";

export type CurrentUser = {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: AppRole;
  theme: "light" | "dark";
};

/**
 * Data Access Layer: the one place that reads the session.
 * Verifies the token with Supabase Auth (getClaims), then reads the profile
 * under RLS. A disabled account is treated as signed out.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  if (error || !claims?.claims?.sub) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, username, email, role, is_active, user_preferences(theme)")
    .eq("id", claims.claims.sub)
    .maybeSingle();

  if (!profile || !profile.is_active || !isRole(profile.role)) return null;

  const prefs = Array.isArray(profile.user_preferences)
    ? profile.user_preferences[0]
    : profile.user_preferences;

  return {
    id: profile.id,
    fullName: profile.full_name,
    username: profile.username,
    email: profile.email,
    role: profile.role,
    theme: prefs?.theme === "light" ? "light" : "dark",
  };
});

/** Signed-in user, or redirect to the "session ended" page. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/session-ended");
  return user;
}

/** Signed-in user with one of the roles, or the 403 page. */
export async function requireRole(...roles: AppRole[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/403");
  return user;
}
