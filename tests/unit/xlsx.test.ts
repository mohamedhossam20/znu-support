import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { buildXlsx, columnName, safeCell } from "@/lib/export/xlsx";
import { readTicketFilters } from "@/lib/tickets/filters";
import { readAuditFilters } from "@/lib/audit";

describe("safeCell (N8: formula injection)", () => {
  it.each(["=1+1", "+SUM(A1)", "-2+3", "@cmd", "\t=1", "\r=1", '=HYPERLINK("http://x")'])("prefixes %j", (v) => {
    expect(safeCell(v)).toBe(`'${v}`);
  });
  it.each(["محمد", "ZNU-2026-000001", "1+1", "a=b", ""])("leaves %j alone", (v) => {
    expect(safeCell(v)).toBe(v);
  });
});

describe("columnName", () => {
  it("maps indexes to letters", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });
});

describe("buildXlsx", () => {
  const file = buildXlsx({
    sheetName: "بلاغات: [تجربة]",
    header: ["الرقم", "الوصف", "العدد"],
    rows: [
      ["ZNU-2026-000001", '=HYPERLINK("http://evil","x")', 3],
      ["ZNU-2026-000002", "<b>&\"نص\"", null],
    ],
  });
  const parts = unzipSync(file);
  const sheet = strFromU8(parts["xl/worksheets/sheet1.xml"]);

  it("is a zip with the workbook parts", () => {
    expect(Object.keys(parts).sort()).toEqual(
      ["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"].sort(),
    );
  });
  it("stores text as text, never as a formula", () => {
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain(`<t xml:space="preserve">'=HYPERLINK(&quot;http://evil&quot;,&quot;x&quot;)</t>`);
  });
  it("escapes XML and keeps numbers as numbers", () => {
    expect(sheet).toContain("&lt;b&gt;&amp;&quot;نص&quot;");
    expect(sheet).toContain('<c r="C2" s="0"><v>3</v></c>');
    expect(sheet).not.toContain('r="C3"');
  });
  it("is right-to-left with a frozen header", () => {
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('state="frozen"');
  });
  it("cleans the sheet name", () => {
    expect(strFromU8(parts["xl/workbook.xml"])).toContain('name="بلاغات   تجربة "');
  });
});

describe("export filters", () => {
  it("drops malformed ticket filters", () => {
    const f = readTicketFilters({ view: "bogus", category: "x", from: "2026-13", to: "2026-12-01", place: "قاعة,(1)" });
    expect(f).toMatchObject({ view: "open", category: "", from: "", to: "2026-12-01", place: "قاعة 1" });
  });
  it("drops malformed audit filters", () => {
    const f = readAuditFilters({ action: "login;drop", actor: "a%b", entity: "ticket", from: "2026-12-01" });
    expect(f).toEqual({ action: "", actor: "a b", entity: "ticket", from: "2026-12-01", to: "" });
  });
});
