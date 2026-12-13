import { describe, expect, it } from "vitest";
import { parseLocationLines } from "@/lib/locations/types";
import {
  BEFORE_WORK,
  REPORTER_STATUS_LABELS,
  TICKET_NUMBER_RE,
  TICKET_STATUSES,
  formatDateTime,
  normalizeTicketNumber,
  ESCALATION_STATUSES,
  NEXT_STEP,
  isLate,
} from "@/lib/tickets/types";

describe("ticket numbers", () => {
  it("accepts ZNU-YYYY-000001 typed in any case, with spaces", () => {
    const n = normalizeTicketNumber("  znu-2026-000125 ");
    expect(n).toBe("ZNU-2026-000125");
    expect(TICKET_NUMBER_RE.test(n)).toBe(true);
  });
  it("refuses anything else", () => {
    for (const bad of ["#ZNU-2026-000125", "ZNU-26-000125", "ZNU-2026-125", "ZNU-QR-ENG-204", ""]) {
      expect(TICKET_NUMBER_RE.test(normalizeTicketNumber(bad))).toBe(false);
    }
  });
});

describe("reporter wording (DSN-04)", () => {
  it("never shows escalation to the reporter", () => {
    for (const s of ["escalated", "eng_assigned", "eng_on_the_way", "eng_started"] as const) {
      expect(REPORTER_STATUS_LABELS[s]).toBe(REPORTER_STATUS_LABELS.started);
    }
  });
  it("has a label for every status", () => {
    for (const s of TICKET_STATUSES) expect(REPORTER_STATUS_LABELS[s]).toBeTruthy();
  });
  it("allows changes only before work starts", () => {
    expect(BEFORE_WORK).toEqual(["new", "assigned", "accepted", "on_the_way"]);
  });
});

describe("formatDateTime (DESIGN.md §9)", () => {
  it("uses Cairo time and Latin digits", () => {
    expect(formatDateTime("2026-12-12T12:35:00Z")).toBe("12 ديسمبر 2026، 2:35 م");
  });
});

describe("parseLocationLines", () => {
  it("still reads names with optional codes", () => {
    expect(parseLocationLines("قاعة 204 | 204\nمكتب المدير")).toEqual([
      { name: "قاعة 204", code: "204" },
      { name: "مكتب المدير", code: "" },
    ]);
  });
});

describe("technician workflow", () => {
  it("offers one next step at a time, with no way back", () => {
    expect(NEXT_STEP.assigned?.to).toBe("accepted");
    expect(NEXT_STEP.accepted?.to).toBe("on_the_way");
    expect(NEXT_STEP.on_the_way?.to).toBe("started");
    expect(NEXT_STEP.started?.to).toBe("closed");
    expect(NEXT_STEP.new).toBeUndefined();
    expect(NEXT_STEP.closed).toBeUndefined();
  });

  it("marks a ticket late only while the technician has not set off", () => {
    const at = "2026-12-13T08:00:00Z";
    expect(isLate({ status: "assigned", response_alert_sent_at: at })).toBe(true);
    expect(isLate({ status: "accepted", response_alert_sent_at: at })).toBe(true);
    expect(isLate({ status: "on_the_way", response_alert_sent_at: at })).toBe(false);
    expect(isLate({ status: "assigned", response_alert_sent_at: null })).toBe(false);
  });
});

describe("engineer workflow", () => {
  it("walks the engineer from accepted to closed, one step at a time", () => {
    expect(NEXT_STEP.escalated).toBeUndefined();
    expect(NEXT_STEP.eng_assigned?.to).toBe("eng_on_the_way");
    expect(NEXT_STEP.eng_on_the_way?.to).toBe("eng_started");
    expect(NEXT_STEP.eng_started?.to).toBe("closed");
  });

  it("hides every escalation step from the reporter", () => {
    for (const s of ESCALATION_STATUSES) expect(REPORTER_STATUS_LABELS[s]).toBe(REPORTER_STATUS_LABELS.started);
  });
});
