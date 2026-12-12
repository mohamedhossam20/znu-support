import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/dal";
import { ROLE_HOME } from "@/lib/roles";

/** No landing page (Planning §5.1): send each role to its own home. */
async function RoleRedirect(): Promise<null> {
  const user = await getCurrentUser();
  redirect(user ? ROLE_HOME[user.role] : "/session-ended");
}

export default function RootPage() {
  return (
    <Suspense>
      <RoleRedirect />
    </Suspense>
  );
}
