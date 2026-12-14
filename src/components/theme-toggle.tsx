"use client";

import { useEffect, useState, useTransition } from "react";
import { setThemeAction } from "@/app/(app)/account/actions";
import { Icon } from "@/components/icons";

export function ThemeToggle({ initial }: { initial: "light" | "dark" }) {
  const [theme, setTheme] = useState(initial);
  const [, startTransition] = useTransition();

  // After signing in, the app is reached by a client-side redirect from the login page, so the
  // theme script in <head> does not run again: apply the account's saved theme here (U1, CON-10).
  useEffect(() => {
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, [initial]);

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
