import type { Metadata } from "next";
import { Suspense } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { Card, PageSkeleton, PageTitle } from "@/components/ui";
import { CategoryRow, NewCategoryForm, type Category } from "@/components/admin-forms";

export const metadata: Metadata = { title: "أنواع الأعطال" };

/** Issue categories (§18.1): add, rename, reorder, switch off. Nothing is deleted. */
async function Categories() {
  await requireRole("super_admin");
  const supabase = await createClient();
  const { data } = await supabase
    .from("issue_categories")
    .select("id, name, is_active, sort_order, ticket_issue_items(count)")
    .order("sort_order")
    .order("name");
  type Row = Omit<Category, "used"> & { ticket_issue_items: { count: number }[] };
  const rows: Category[] = ((data ?? []) as unknown as Row[]).map(({ ticket_issue_items, ...c }) => ({
    ...c,
    used: ticket_issue_items[0]?.count ?? 0,
  }));
  const nextOrder = Math.min(999, rows.reduce((m, c) => Math.max(m, c.sort_order), 0) + 1);

  return (
    <>
      <PageTitle
        title="أنواع الأعطال"
        description="القائمة التي يختار منها مقدم البلاغ. النوع المتوقف لا يظهر في البلاغات الجديدة، والبلاغات السابقة تحتفظ باسمه."
      />
      <div className="grid grid-cols-1 xl:grid-cols-[2fr_1fr] gap-lg items-start">
        <Card>
          <h2 className="font-display text-body-lg font-bold mb-md">الأنواع الحالية ({rows.length})</h2>
          {rows.length === 0 ? (
            <p className="text-body-md text-on-surface-variant">لا توجد أنواع بعد.</p>
          ) : (
            <ul className="divide-y divide-outline rounded-sm border border-outline">
              {rows.map((c) => (
                <CategoryRow key={c.id} c={c} />
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <h2 className="font-display text-body-lg font-bold mb-md">إضافة نوع جديد</h2>
          <NewCategoryForm nextOrder={nextOrder} />
        </Card>
      </div>
    </>
  );
}

export default function CategoriesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Categories />
    </Suspense>
  );
}
