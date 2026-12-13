import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { requireUser } from "@/lib/auth/dal";
import { NAV, ROLE_LABELS } from "@/lib/roles";
import { logoutAction } from "@/app/(auth)/actions";
import { Icon } from "@/components/icons";
import { Logo } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { MobileNav, NavLinks } from "@/components/nav-links";
import { BellLoader } from "@/components/notifications/bell-loader";
import { MaintenanceBanner } from "@/components/maintenance-banner";
import pkg from "../../package.json";

/** Signed-in frame: sidebar per role (DESIGN.md §4, §7), header, logout. */
export async function Shell({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const items = NAV[user.role];

  const sidebar = (
    <div className="flex h-full flex-col gap-lg p-md">
      <Link href="/" className="flex items-center gap-sm">
        <Logo size={40} />
        <span className="font-display text-label-lg leading-tight" dir="ltr">
          ZNU Technical Support
        </span>
      </Link>
      <NavLinks items={items} />
      <div className="mt-auto flex flex-col gap-sm border-t border-outline pt-md">
        <Link href="/account" className="flex flex-col rounded-sm px-sm py-xs hover:bg-surface-high">
          <span className="text-label-lg text-on-surface">{user.fullName}</span>
          <span className="text-label-md text-on-surface-variant">{ROLE_LABELS[user.role]}</span>
        </Link>
        <form action={logoutAction}>
          <button
            type="submit"
            className="flex w-full items-center gap-sm rounded-sm px-sm py-xs text-label-lg text-error hover:bg-error/10"
          >
            <Icon name="logout" />
            تسجيل الخروج
          </button>
        </form>
        {user.role === "super_admin" && (
          <p className="px-sm text-label-sm text-on-surface-variant" dir="ltr">
            v{pkg.version}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <aside className="hidden lg:block lg:w-[272px] lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh border-l border-outline bg-surface-container/80">
        {sidebar}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-outline bg-surface-container/95 backdrop-blur-xl px-md lg:px-xl py-sm">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-md">
            <div className="flex items-center gap-sm">
              <MobileNav>{sidebar}</MobileNav>
              <span className="font-display text-label-lg lg:hidden" dir="ltr">
                ZNU Technical Support
              </span>
              {user.role !== "reporter" && (
                <form action="/search" role="search" className="hidden md:block">
                  <label htmlFor="header-q" className="sr-only">
                    بحث في النظام
                  </label>
                  <input
                    id="header-q"
                    name="q"
                    maxLength={60}
                    placeholder="بحث: رقم بلاغ، اسم، مكان…"
                    className="h-10 w-72 rounded-sm border border-field-border bg-surface-high px-sm text-body-md"
                  />
                </form>
              )}
            </div>
            <div className="flex items-center gap-sm">
              <Suspense fallback={<span className="h-10 w-10 rounded-sm border border-outline bg-surface-high" />}>
                <BellLoader user={user} />
              </Suspense>
              <ThemeToggle initial={user.theme} />
            </div>
          </div>
        </header>
        <Suspense fallback={null}>
          <MaintenanceBanner isAdmin={user.role === "super_admin"} />
        </Suspense>
        <main className="mx-auto w-full max-w-[1440px] flex-1 p-md lg:p-xl">{children}</main>
      </div>
    </div>
  );
}

export function ShellSkeleton() {
  return (
    <div className="min-h-dvh lg:flex" aria-busy="true">
      <aside className="hidden lg:block lg:w-[272px] border-l border-outline bg-surface-container/80" />
      <div className="flex-1 p-xl">
        <div className="h-8 w-48 animate-pulse rounded-sm bg-surface-high" />
      </div>
    </div>
  );
}
