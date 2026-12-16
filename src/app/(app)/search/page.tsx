import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { searchTerm } from "@/lib/search";
import { ROLE_LABELS, type AppRole } from "@/lib/roles";
import { Card, PageSkeleton, buttonClass } from "@/components/ui";
import { Icon, type AnyIcon } from "@/components/icons";
import { TICKET_LIST_COLUMNS, TicketList, type TicketRow } from "@/components/tickets/ticket-list";

export const metadata: Metadata = { title: "البحث" };

const TICKET_HREF: Record<Exclude<AppRole, "reporter">, string> = {
  super_admin: "/admin/tickets/",
  engineer: "/engineer/tickets/",
  technician: "/technician/tickets/",
};

/** What the page is for, and what each role can look up: shown until a search is made. */
type Guide = { icon: AnyIcon; title: string; by: string; opens: string };
const TICKETS: Guide = { icon: "ticket", title: "البلاغات", by: "برقم البلاغ، أو المكان، أو كلمة من الوصف", opens: "تفتح صفحة البلاغ" };
const PEOPLE: Guide = { icon: "users", title: "المستخدمون", by: "بالاسم أو اسم المستخدم", opens: "تفتح بيانات الحساب" };
const PLACES: Guide = { icon: "building", title: "الأماكن", by: "باسم المبنى أو كوده، أو الدور، أو القاعة", opens: "تفتح صفحة المبنى" };
const ISSUES: Guide = { icon: "category", title: "أنواع الأعطال", by: "باسم نوع العطل", opens: "تعرض كل بلاغات هذا النوع" };

const GUIDE: Record<Exclude<AppRole, "reporter">, { brief: string; items: Guide[] }> = {
  super_admin: {
    brief: "مكان واحد للوصول إلى أي شيء مسجّل في النظام، بدل البحث في كل صفحة وحدها. اكتب ما تعرفه، ثم اضغط على النتيجة لتفتحها.",
    items: [TICKETS, PEOPLE, PLACES, ISSUES],
  },
  engineer: {
    brief: "مكان واحد للوصول إلى البلاغات والمستخدمين والأماكن، بدل البحث في كل صفحة وحدها. اكتب ما تعرفه، ثم اضغط على النتيجة لتفتحها.",
    items: [TICKETS, PEOPLE, PLACES],
  },
  technician: {
    brief: "للوصول بسرعة إلى أي بلاغ من بلاغاتك، الحالية والسابقة. اكتب ما تعرفه عنه، ثم اضغط على النتيجة لتفتحها.",
    items: [TICKETS],
  },
};

function SectionTitle({ icon, children }: { icon: AnyIcon; children: string }) {
  return (
    <h2 className="flex items-center gap-xs text-body-lg font-semibold">
      <Icon name={icon} className="text-primary" />
      {children}
    </h2>
  );
}

/**
 * Global search (Planning §14.1, §14.3). Every query runs as the user, so RLS decides the scope:
 * a technician finds only his tickets; engineers and the Super Admin also find people and places.
 * Reporters have no search list: they follow their own ticket by number on the tracking page.
 */
async function Results({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const raw = (await searchParams).q;
  if (user.role === "reporter") redirect(typeof raw === "string" && raw ? `/track?number=${encodeURIComponent(raw.slice(0, 40))}` : "/track");
  const role = user.role;
  const q = searchTerm(raw);
  const staff = role === "super_admin" || role === "engineer";
  const area = role === "super_admin" ? "/admin" : "/engineer";
  const supabase = await createClient();
  const like = `%${q}%`;
  // searchTerm() turns the dot of a username into a space; "_" matches any one character.

  const [tickets, people, buildings, floors, locations, categories] = q.length < 2
    ? [null, null, null, null, null, null]
    : await Promise.all([
        supabase
          .from("tickets")
          .select(TICKET_LIST_COLUMNS)
          .or(["ticket_number", "building_name_snap", "floor_name_snap", "location_name_snap", "description"].map((c) => `${c}.ilike.${like}`).join(","))
          .order("created_at", { ascending: false })
          .limit(20),
        staff
          ? supabase
              .from("profiles")
              .select("id, full_name, username, role, is_active")
              .or(`full_name.ilike.${like},username.ilike.${like.replaceAll(" ", "_")}`)
              .is("deleted_at", null)
              .in("role", role === "super_admin" ? ["reporter", "technician", "engineer", "super_admin"] : ["reporter", "technician"])
              .order("full_name")
              .limit(10)
          : null,
        staff ? supabase.from("buildings").select("id, code, name").or(`name.ilike.${like},code.ilike.${like}`).order("name").limit(10) : null,
        staff ? supabase.from("floors").select("id, name, building:buildings(id, name)").ilike("name", like).limit(10) : null,
        staff ? supabase.from("locations").select("id, name, floor:floors(name, building:buildings(id, name))").ilike("name", like).limit(10) : null,
        role === "super_admin" ? supabase.from("issue_categories").select("id, name").ilike("name", like).order("sort_order").limit(10) : null,
      ]);

  type Person = { id: string; full_name: string; username: string; role: AppRole; is_active: boolean };
  type Building = { id: string; code: string; name: string };
  type Floor = { id: string; name: string; building: { id: string; name: string } | null };
  type Loc = { id: string; name: string; floor: { name: string; building: { id: string; name: string } | null } | null };
  const ticketRows = (tickets?.data ?? []) as unknown as TicketRow[];
  const peopleRows = (people?.data ?? []) as unknown as Person[];
  const places = [
    ...((buildings?.data ?? []) as Building[]).map((b) => ({ key: `b${b.id}`, label: b.name, sub: `مبنى · ${b.code}`, building: b.id })),
    ...((floors?.data ?? []) as unknown as Floor[]).map((f) => ({ key: `f${f.id}`, label: f.name, sub: `دور · ${f.building?.name ?? ""}`, building: f.building?.id })),
    ...((locations?.data ?? []) as unknown as Loc[]).map((l) => ({
      key: `l${l.id}`,
      label: l.name,
      sub: `موقع · ${l.floor?.building?.name ?? ""} · ${l.floor?.name ?? ""}`,
      building: l.floor?.building?.id,
    })),
  ];
  const categoryRows = (categories?.data ?? []) as { id: string; name: string }[];
  const guide = GUIDE[role];
  const nothing = q.length >= 2 && !ticketRows.length && !peopleRows.length && !places.length && !categoryRows.length;

  return (
    <>
      <div className="flex flex-col gap-lg">
        <Card className="flex flex-col gap-md">
          <div className="flex items-start gap-md">
            <span className="hidden size-12 shrink-0 items-center justify-center rounded-sm bg-primary-container text-on-primary-container sm:flex">
              <Icon name="search" size={26} />
            </span>
            <div>
              <h1 className="font-display text-headline-sm lg:text-headline-md">البحث</h1>
              <p className="mt-xxs max-w-[70ch] text-body-md text-on-surface-variant">{guide.brief}</p>
            </div>
          </div>
          <form action="/search" className="flex gap-xs" role="search">
            <label htmlFor="global-q" className="sr-only">
              كلمة البحث
            </label>
            <input
              id="global-q"
              name="q"
              type="search"
              defaultValue={q}
              autoFocus
              minLength={2}
              maxLength={60}
              placeholder={role === "technician" ? "رقم بلاغ، مبنى، قاعة…" : "رقم بلاغ، اسم، مبنى، قاعة…"}
              className="h-12 min-w-0 flex-1 rounded-sm border border-field-border bg-surface-high px-md text-body-md placeholder:text-on-surface-variant/70"
            />
            <button type="submit" className={buttonClass("primary", "h-12! shrink-0 px-lg!")}>
              بحث
            </button>
          </form>
          {q.length === 1 && <p className="text-label-lg text-warning">اكتب حرفين على الأقل.</p>}
        </Card>

        {q.length < 2 && (
          <section className="flex flex-col gap-sm">
            <h2 className="text-body-lg font-semibold">ما الذي يمكنك البحث عنه؟</h2>
            <ul className="grid gap-md sm:grid-cols-2">
              {guide.items.map((g) => (
                <li key={g.title} className="flex items-start gap-sm rounded-md border border-outline bg-surface-container p-md">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-surface-high text-primary">
                    <Icon name={g.icon} />
                  </span>
                  <div>
                    <h3 className="text-body-md font-semibold">{g.title}</h3>
                    <p className="text-label-lg text-on-surface-variant">{g.by}</p>
                    <p className="mt-xxs text-label-md text-on-surface-variant">النتيجة: {g.opens}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {nothing && (
          <Card className="flex flex-col items-center gap-xs text-center">
            <Icon name="search" size={32} className="text-on-surface-variant" />
            <p className="text-body-lg font-semibold">لا توجد نتائج لـ «{q}»</p>
            <p className="text-body-md text-on-surface-variant">راجع الكتابة، أو جرّب جزءًا من الاسم أو رقم البلاغ.</p>
          </Card>
        )}

        {ticketRows.length > 0 && (
          <section className="flex flex-col gap-sm">
            <SectionTitle icon="ticket">البلاغات</SectionTitle>
            <TicketList rows={ticketRows} href={(t) => TICKET_HREF[role] + t.ticket_number} empty="" />
            {role === "super_admin" && ticketRows.length === 20 && (
              <Link href={`/admin/tickets?view=all&place=${encodeURIComponent(q)}`} className="text-label-lg text-primary hover:underline">
                عرض كل النتائج مع الفلاتر
              </Link>
            )}
          </section>
        )}

        {peopleRows.length > 0 && (
          <section className="flex flex-col gap-sm">
            <SectionTitle icon="users">المستخدمون</SectionTitle>
            <Card>
              <ul className="flex flex-col divide-y divide-outline">
                {peopleRows.map((p) => (
                  <li key={p.id}>
                    <Link href={`${area}/users?q=${encodeURIComponent(p.username)}`} className="flex flex-wrap justify-between gap-sm py-xs hover:text-primary">
                      <span className="text-body-md">
                        {p.full_name} {!p.is_active && <span className="text-label-md text-error">(موقوف)</span>}
                      </span>
                      <span className="text-label-md text-on-surface-variant">
                        {ROLE_LABELS[p.role]} · <span dir="ltr">{p.username}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        {places.length > 0 && (
          <section className="flex flex-col gap-sm">
            <SectionTitle icon="building">المباني والأدوار والمواقع</SectionTitle>
            <Card>
              <ul className="flex flex-col divide-y divide-outline">
                {places.map((p) => (
                  <li key={p.key}>
                    <Link href={`${area}/locations${p.building ? `?building=${p.building}` : ""}`} className="flex flex-wrap justify-between gap-sm py-xs hover:text-primary">
                      <span className="text-body-md">{p.label}</span>
                      <span className="text-label-md text-on-surface-variant">{p.sub}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        )}

        {categoryRows.length > 0 && (
          <section className="flex flex-col gap-sm">
            <SectionTitle icon="category">أنواع الأعطال</SectionTitle>
            <div className="flex flex-wrap gap-xs">
              {categoryRows.map((c) => (
                <Link key={c.id} href={`/admin/tickets?view=all&category=${c.id}`} className="rounded-full border border-outline px-md py-xs text-label-lg hover:border-primary">
                  {c.name}
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

export default function SearchPage(props: PageProps<"/search">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Results searchParams={props.searchParams} />
    </Suspense>
  );
}
