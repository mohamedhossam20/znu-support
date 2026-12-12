"use client";

import type { ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Icon } from "@/components/icons";

/** Accessible dialog (Radix): focus trap, Escape to close, RTL. */
export function Modal({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink-950/70 backdrop-blur-sm" />
        <Dialog.Content
          dir="rtl"
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-32px)] max-w-[560px] max-h-[90dvh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-lg border border-outline bg-surface-container p-lg"
        >
          <div className="flex items-center justify-between mb-md">
            <Dialog.Title className="font-display text-headline-sm">{title}</Dialog.Title>
            <Dialog.Close aria-label="إغلاق" className="inline-flex w-9 h-9 items-center justify-center rounded-xs text-on-surface-variant">
              <Icon name="close" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
