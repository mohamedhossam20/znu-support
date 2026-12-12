import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui";
import { UsersPage } from "@/components/users/users-page";

export const metadata: Metadata = { title: "المستخدمون" };

export default function Page({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <UsersPage basePath="/admin/users" searchParams={searchParams} />
    </Suspense>
  );
}
