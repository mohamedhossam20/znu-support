import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { PageSkeleton } from "@/components/ui";

/** Only the engineer role may open /engineer (the database enforces the same through RLS). */
export default function AreaLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Guard>{children}</Guard>
    </Suspense>
  );
}

async function Guard({ children }: { children: React.ReactNode }) {
  await requireRole("engineer");
  return children;
}
