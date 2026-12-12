import { Logo } from "@/components/ui";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="min-h-dvh flex items-center justify-center p-md">
      <div className="w-full max-w-[420px]">
        <div className="flex flex-col items-center gap-sm mb-lg text-center">
          <Logo size={64} />
          <p className="font-display text-headline-sm" dir="ltr">
            ZNU Technical Support
          </p>
          <p className="text-label-lg text-on-surface-variant">نظام الدعم الفني</p>
        </div>
        <div className="glass-panel rounded-lg p-lg">{children}</div>
      </div>
    </main>
  );
}
