"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import type { NavItem } from "@/lib/roles";
import { Icon } from "@/components/icons";
import { cx } from "@/components/ui";

/** The menu scrolls on its own, apart from the page; the logo and the account stay in view. */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);

  // Opened on a page low in the list: bring its item into view.
  useEffect(() => {
    nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <nav
      ref={nav}
      aria-label="القائمة الرئيسية"
      className="-mx-xs min-h-0 flex-1 overflow-y-auto overscroll-contain px-xs py-xxs [scrollbar-width:thin]"
    >
      <ul className="flex flex-col gap-xxs">
        {items.map((item) => {
          // An area's root (e.g. /admin) is active only on itself; deeper items match their subtree.
          const isRoot = item.href.split("/").length === 2;
          const active = isRoot ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex items-center gap-sm rounded-sm px-sm py-xs text-label-lg transition-colors",
                  active ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant hover:bg-surface-high",
                )}
              >
                <Icon name={item.icon} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Drawer for screens under 1024px (DESIGN.md §4.2). */
export function MobileNav({ children }: { children: ReactNode }) {
  // Remember the page the drawer was opened on; navigating elsewhere closes it.
  const pathname = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  return (
    <Dialog.Root open={open} onOpenChange={(o) => setOpenOn(o ? pathname : null)}>
      <Dialog.Trigger
        aria-label="فتح القائمة"
        className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-sm border border-outline bg-surface-high"
      >
        <Icon name="menu" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-ink-950/70 backdrop-blur-sm" />
        <Dialog.Content
          dir="rtl"
          className="fixed inset-y-0 right-0 z-40 w-[288px] max-w-[85vw] bg-surface-container border-l border-outline"
        >
          <Dialog.Title className="sr-only">القائمة</Dialog.Title>
          <Dialog.Close
            aria-label="إغلاق القائمة"
            className="absolute left-sm top-sm inline-flex items-center justify-center w-9 h-9 rounded-xs text-on-surface-variant"
          >
            <Icon name="close" />
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
