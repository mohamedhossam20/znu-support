import type { ReactNode } from "react";
import { HELPER_STATUS_LABELS, formatDateTime } from "@/lib/tickets/types";
import type { EscalationInfo, HelperRequest } from "@/lib/tickets/escalation";
import { Badge, Card } from "@/components/ui";

/** What the technician tried before escalating (Planning §12.1–§12.2), for the team only. */
export function EscalationCard({
  escalation,
  helpers = [],
  engineerName,
  children,
}: {
  escalation: EscalationInfo;
  helpers?: HelperRequest[];
  engineerName?: string | null;
  children?: ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center gap-xs">
        <h2 className="font-display text-body-lg font-bold">تفاصيل التصعيد</h2>
        {escalation.status === "pending" && <Badge tone="warning">بانتظار مهندس</Badge>}
        {escalation.status === "pending" && escalation.alert_sent_at && <Badge tone="error">متأخر</Badge>}
      </div>
      <dl className="grid grid-cols-1 gap-sm text-body-md">
        <div>
          <dt className="text-label-md text-on-surface-variant">سبب التصعيد</dt>
          <dd className="whitespace-pre-wrap break-words">{escalation.reason}</dd>
        </div>
        <div>
          <dt className="text-label-md text-on-surface-variant">الخطوات التي جربها الفني</dt>
          <dd className="whitespace-pre-wrap break-words">{escalation.steps_attempted}</dd>
        </div>
        <div>
          <dt className="text-label-md text-on-surface-variant">النتيجة</dt>
          <dd className="whitespace-pre-wrap break-words">{escalation.results}</dd>
        </div>
        <div className="text-label-md text-on-surface-variant">
          {formatDateTime(escalation.created_at)}
          {escalation.escalator && ` · ${escalation.escalator.full_name}`}
        </div>
        {engineerName && (
          <div>
            <dt className="text-label-md text-on-surface-variant">المهندس المسؤول</dt>
            <dd>{engineerName}</dd>
          </div>
        )}
        {helpers.length > 0 && (
          <div>
            <dt className="text-label-md text-on-surface-variant">طلبات المهندس المساعد</dt>
            <dd>
              <ul className="flex flex-col gap-xs">
                {helpers.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-xs">
                    <span>{h.helper?.full_name ?? "مهندس"}</span>
                    <Badge tone={h.status === "accepted" ? "success" : h.status === "pending" ? "info" : "neutral"}>
                      {HELPER_STATUS_LABELS[h.status]}
                    </Badge>
                    {h.cancel_reason && <span className="text-label-md text-on-surface-variant">({h.cancel_reason})</span>}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        )}
      </dl>
      {children}
    </Card>
  );
}
