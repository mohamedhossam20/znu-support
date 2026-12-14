// Supabase settings read while the app runs, never baked in at build time: the Docker image is
// built once on GitHub and is public (DEP-03), so it holds no address or key of any server.
// Names are read with process.env[name] so the bundler never inlines them.

function env(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  return undefined;
}

function required(...names: string[]): string {
  const value = env(...names);
  if (!value) throw new Error(`Missing environment variable ${names[0]}`);
  return value;
}

/**
 * One cookie name everywhere. By default Supabase derives it from the API address, but the server
 * reaches Supabase on the internal network while the browser uses the public domain: the names
 * would differ and Realtime in the browser would not find the session.
 */
export const AUTH_COOKIE = "sb-znu-auth-token";

export const supabaseConfig = {
  /** Where the server reaches Supabase (internal address in production). */
  get url() {
    return required("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL");
  },
  /** Where the browser reaches Supabase (the public domain; only Realtime is used there). */
  get publicUrl() {
    return required("SUPABASE_PUBLIC_URL", "NEXT_PUBLIC_SUPABASE_URL");
  },
  /** Public by design: every request is still checked by RLS. */
  get anonKey() {
    return required("SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY");
  },
  get vapidPublicKey() {
    return env("VAPID_PUBLIC_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY") ?? null;
  },
};
