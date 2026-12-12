import type { Metadata } from "next";
import { Suspense } from "react";
import QRCode from "qrcode";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";
import { PrintButton } from "./print-button";
import styles from "./labels.module.css";

export const metadata: Metadata = { title: "ملصقات QR" };

type Label = { id: string; code: string; name: string; floor: string; svg: string };

/**
 * QR labels for printing (DESIGN.md §10): several per A4 page, saved as PDF from the browser
 * (TECH_STACK_PROPOSAL: server PDF libraries shape Arabic poorly). The workstation user is
 * never printed (Planning §6.1).
 */
async function Labels({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("super_admin", "engineer");
  const params = await searchParams;
  const supabase = await createClient();

  let buildingId = typeof params.building === "string" ? params.building : "";
  const locationId = typeof params.location === "string" ? params.location : "";
  if (locationId) {
    const { data } = await supabase.from("locations").select("floor_id, floors(building_id)").eq("id", locationId).maybeSingle();
    const floor = Array.isArray(data?.floors) ? data?.floors[0] : data?.floors;
    buildingId = floor?.building_id ?? "";
  }
  const { data: building } = buildingId
    ? await supabase.from("buildings").select("id, name, code").eq("id", buildingId).maybeSingle()
    : { data: null };
  if (!building) {
    return <p className={styles.empty}>المبنى أو الموقع غير موجود.</p>;
  }

  const { data: rows } = await supabase.rpc("admin_list_locations", { p_building_id: building.id });
  const chosen = (rows ?? []).filter(
    (r: { id: string; is_active: boolean }) => r.is_active && (!locationId || r.id === locationId),
  );
  const base = serverEnv.appUrl.replace(/\/$/, "");
  const labels: Label[] = await Promise.all(
    chosen.map(async (r: { id: string; code: string; name: string; floor_name: string; token: string }) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      floor: r.floor_name,
      svg: await QRCode.toString(`${base}/r/${r.token}`, { type: "svg", errorCorrectionLevel: "M", margin: 1 }),
    })),
  );
  const isLocal = /localhost|127\.0\.0\.1/.test(base);

  return (
    <>
      <div className={styles.toolbar}>
        <div>
          <h1>ملصقات {building.name}</h1>
          <p>
            {labels.length} ملصق · الرابط داخل الكود: <span dir="ltr">{base}/r/…</span>
          </p>
          {isLocal && (
            <p className={styles.warning} role="alert">
              الأكواد دي بتشاور على جهاز التطوير (localhost) ومش هتشتغل من الموبايل. متطبعهاش قبل تثبيت الدومين النهائي.
            </p>
          )}
        </div>
        <PrintButton />
      </div>
      <main className={styles.sheet}>
        {labels.map((l) => (
          <article key={l.id} className={styles.label}>
            <header>
              {/* eslint-disable-next-line @next/next/no-img-element -- printed page, local static asset */}
              <img src="/logo.png" alt="" width={28} height={28} />
              <span>ZNU Technical Support</span>
            </header>
            <div className={styles.qr} dangerouslySetInnerHTML={{ __html: l.svg }} />
            <p className={styles.code} dir="ltr">
              {l.code}
            </p>
            <p className={styles.name}>
              {building.name} · {l.floor} · {l.name}
            </p>
            <p className={styles.hint}>امسح الكود للإبلاغ عن عطل</p>
          </article>
        ))}
      </main>
    </>
  );
}

export default function LabelsPage({ searchParams }: PageProps<"/labels">) {
  return (
    <div className={styles.page}>
      <Suspense fallback={<p className={styles.empty}>جارٍ تجهيز الملصقات…</p>}>
        <Labels searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
