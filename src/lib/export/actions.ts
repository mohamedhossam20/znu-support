"use server";

import { getCurrentUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { isExportKind } from "@/lib/export/datasets";

/** Logs a PDF export when the print dialog opens (CON-14). The database checks the role again. */
export async function logPrintAction(kind: string, filters: Record<string, string | string[]>, rows: number): Promise<void> {
  const user = await getCurrentUser();
  if (!user || !(isExportKind(kind) || kind === "ticket")) return;
  const supabase = await createClient();
  await supabase.rpc("log_export", { p_kind: kind, p_format: "pdf", p_filters: filters, p_rows: Math.max(0, Math.floor(rows)) });
}
