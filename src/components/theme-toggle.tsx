"use client";

import { useState, useTransition } from "react";
import { setThemeAction } from "@/app/(app)/account/actions";
import { Icon } from "@/components/icons";

export function ThemeToggle({ initial }: { initial: "light" | "dark" }) {
  const [theme, setTheme] = useState(initial);
  const [, startTransition] = useTransition();

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.classList.toggle("dark", next === "dark");
    startTransition(() => setThemeAction(next));
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "التبديل للوضع الفاتح" : "التبديل للوضع الداكن"}
      className="inline-flex items-center justify-center w-10 h-10 rounded-sm border border-outline bg-surface-high text-on-surface-variant hover:text-on-surface"
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
