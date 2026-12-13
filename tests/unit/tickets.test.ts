import { describe, expect, it } from "vitest";
import { parseLocationLines } from "@/lib/locations/types";
import {
  BEFORE_WORK,
  REPORTER_STATUS_LABELS,
  TICKET_NUMBER_RE,
  TICKET_STATUSES,
  formatDateTime,
  normalizeTicketNumber,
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
