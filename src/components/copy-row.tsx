"use client";

import { useState } from "react";
import { Button } from "@/components/ui";
import { Icon } from "@/components/icons";

/** A value with a copy button (one-time credentials, ticket numbers). */
export function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-sm rounded-sm border border-outline bg-surface-high px-sm py-xs">
      <div className="min-w-0">
        <p className="text-label-md text-on-surface-variant">{label}</p>
        <p dir="ltr" className="text-left font-mono text-body-md break-all">
          {value}
        </p>
      </div>
      <Button
        variant="secondary"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        }}
      >
        <Icon name="copy" size={16} />
        {copied ? "تم النسخ" : "نسخ"}
      </Button>
    </div>
  );
}
