import type { Metadata } from "next";
import { Suspense, type CSSProperties } from "react";
import { requireRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { serverEnv } from "@/lib/env";
import { fitText, qrWithLogo } from "@/lib/qr-label";
import { PrintButton } from "./print-button";
import styles from "./labels.module.css";

export const metadata: Metadata = { title: "ملصقات QR" };

type Label = { id: string; code: string; name: string; floor: string; svg: string };

/**
 * QR labels for printing (DESIGN.md §10): one landscape A4 sheet per place (UI-02), saved as PDF from the browser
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
  const labels: Label[] = chosen.map((r: { id: string; code: string; name: string; floor_name: string; token: string }) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    floor: r.floor_name,
    svg: qrWithLogo(`${base}/r/${r.token}`),
  }));
  const isLocal = /localhost|127\.0\.0\.1/.test(base);

  return (
    <>
      <div className={styles.toolbar}>
        <div>
          <h1>ملصقات {building.name}</h1>
          <p>
            {labels.length} ورقة A4 بالعرض · الرابط داخل الكود: <span dir="ltr">{base}/r/…</span>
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
        {labels.map((l) => {
          const place = `${building.name}، ${l.floor}`;
          return (
            <article key={l.id} className={styles.label}>
              <div className={styles.frame}>
                <header>
                  <h2 style={{ "--size": fitText(l.name, 25, 11) } as CSSProperties}>{l.name}</h2>
                  <p style={{ "--size": fitText(place, 7.5, 5) } as CSSProperties}>{place}</p>
                </header>
                <div className={styles.qr} dangerouslySetInnerHTML={{ __html: l.svg }} />
                <footer>
                  <span dir="ltr">ZNU Technical Support</span>
                  <strong>امسح الكود للإبلاغ عن عطل</strong>
                  <span className={styles.code} dir="ltr">
                    {l.code}
                  </span>
                </footer>
              </div>
            </article>
          );
        })}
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
