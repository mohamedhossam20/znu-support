import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { PageSkeleton } from "@/components/ui";

/** Only the super_admin role may open /admin (the database enforces the same through RLS). */
export default function AreaLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

async function Guard({ children }: { children: React.ReactNode }) {
  await requireRole("super_admin");
  return children;
}
