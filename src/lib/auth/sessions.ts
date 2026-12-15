import "server-only";
import { createStatelessClient } from "@/lib/supabase/admin";

/** Signs the user out everywhere (§5.2: a new password ends old sessions). */
export async function endAllSessions(email: string, password: string) {
  const temp = createStatelessClient();
  const { error } = await temp.auth.signInWithPassword({ email, password });
  if (!error) await temp.auth.signOut({ scope: "global" });
}
