import Link from "next/link";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { manageableRoles, ROLE_LABELS, isRole } from "@/lib/roles";
import { Card, PageTitle, buttonClass } from "@/components/ui";
import { UsersTable, CreateUserButton, type UserRow, type OrgUnitOption } from "./users-table";

const PAGE_SIZE = 25;

/** Request-time check, kept out of the component body. */
function isFuture(timestamp: string | null): boolean {
  return timestamp !== null && new Date(timestamp).getTime() > Date.now();
}

/**
 * One screen for the Super Admin and the engineer (DSN-03). The role decides
 * which accounts are listed and which actions appear; the database enforces it.
 */
export async function UsersPage({
  basePath,
  searchParams,
}: {
  basePath: "/admin/users" | "/engineer/users";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireRole("super_admin", "engineer");
  const params = await searchParams;
  const roles = manageableRoles(actor.role);
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const roleFilter = typeof params.role === "string" && isRole(params.role) && roles.includes(params.role) ? params.role : null;
  const page = Math.max(1, Number(params.page) || 1);

  const supabase = await createClient();
  let query = supabase
    .from("profiles")
    .select(
      "id, full_name, username, email, phone, role, org_unit_id, department, is_active, locked_until, org_units(name)",
      { count: "exact" },
    )
    .is("deleted_at", null)
    .in("role", roleFilter ? [roleFilter] : roles)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (q) {
    // Escape characters that have meaning in PostgREST filters.
    const term = q.replace(/[%,()*\\]/g, " ");
    query = query.or(`full_name.ilike.%${term}%,username.ilike.%${term}%,email.ilike.%${term}%`);
  }

  const [{ data, count }, { data: units }] = await Promise.all([
    query,
    supabase.from("org_units").select("id, name, type, is_active").order("name"),
  ]);

  const rows: UserRow[] = (data ?? []).map((p) => {
    const unit = Array.isArray(p.org_units) ? p.org_units[0] : p.org_units;
    return {
      id: p.id,
      fullName: p.full_name,
      username: p.username,
      email: p.email,
      phone: p.phone ?? "",
      role: p.role,
      orgUnitId: p.org_unit_id ?? "",
      orgUnitName: unit?.name ?? "",
      department: p.department ?? "",
      isActive: p.is_active,
      locked: isFuture(p.locked_until),
      isSelf: p.id === actor.id,
    };
  });
  const orgUnits: OrgUnitOption[] = (units ?? []).map((u) => ({ id: u.id, name: u.name, active: u.is_active }));
  const totalPages = Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE));

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (roleFilter) sp.set("role", roleFilter);
    if (p > 1) sp.set("page", String(p));
    const s = sp.toString();
    return s ? `${basePath}?${s}` : basePath;
  };

  return (
    <>
      <PageTitle
        title={actor.role === "super_admin" ? "المستخدمون والصلاحيات" : "حسابات المبلّغين والفنيين"}
        description={`${count ?? 0} حساب`}
        actions={<CreateUserButton roles={roles} orgUnits={orgUnits} />}
      />
      <Card className="p-md">
        <form className="flex flex-wrap items-end gap-sm mb-md" role="search">
          <div className="flex flex-col gap-xxs grow min-w-[220px]">
            <label htmlFor="q" className="text-label-lg">بحث</label>
            <input
              id="q"
              name="q"
              defaultValue={q}
              placeholder="الاسم أو اسم المستخدم أو البريد"
              className="h-11 rounded-sm bg-surface-high px-sm text-body-md border border-field-border"
            />
          </div>
          {roles.length > 1 && (
            <div className="flex flex-col gap-xxs">
              <label htmlFor="role" className="text-label-lg">الدور</label>
              <select id="role" name="role" defaultValue={roleFilter ?? ""} className="h-11 rounded-sm bg-surface-high px-sm text-body-md border border-field-border">
                <option value="">كل الأدوار</option>
                {roles.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
          )}
          <button type="submit" className={buttonClass("secondary")}>عرض</button>
        </form>

        <UsersTable rows={rows} roles={roles} orgUnits={orgUnits} canUnlock={actor.role === "super_admin"} canResetPassword={actor.role === "super_admin"} canDelete={actor.role === "super_admin"} />

        {totalPages > 1 && (
          <nav aria-label="الصفحات" className="mt-md flex items-center justify-between text-label-lg">
            {page > 1 ? <Link className="text-primary" href={pageHref(page - 1)}>السابق</Link> : <span />}
            <span className="text-on-surface-variant">صفحة {page} من {totalPages}</span>
            {page < totalPages ? <Link className="text-primary" href={pageHref(page + 1)}>التالي</Link> : <span />}
          </nav>
        )}
      </Card>
    </>
  );
}
