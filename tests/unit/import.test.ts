import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { buildXlsx } from "@/lib/export/xlsx";
import { XlsxError, columnIndex, decodeXml, readFirstSheet } from "@/lib/import/read-xlsx";
import { IMPORT_DEFS, fixPhone, parseRows } from "@/lib/import/entities";

/** A workbook as Excel saves it: shared strings, numbers, a gap column and an empty row. */
function excelLike(): Uint8Array {
  const files = {
    "xl/workbook.xml": `<workbook xmlns:r="r"><sheets><sheet name="بيانات" sheetId="1" r:id="rId7"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId7" Type="x" Target="worksheets/sheet3.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t>الاسم</t></si><si><r><t>النو</t></r><r><t xml:space="preserve">ع</t></r></si><si><t>كلية الهندسة &amp; التكنولوجيا</t></si><si><t>كلية</t></si></sst>`,
    "xl/worksheets/sheet3.xml":
      `<worksheet><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>` +
      `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2" t="s"><v>3</v></c><c r="D2"><v>204</v></c></row>` +
      `<row r="4"><c r="A4" t="inlineStr"><is><t>  إدارة   الجودة </t></is></c><c r="C4" t="str"><f>"x"</f><v>إدارة</v></c></row>` +
      `</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
}

describe("readFirstSheet", () => {
  it("reads shared strings, rich text, inline strings and cached formula values", () => {
    expect(readFirstSheet(excelLike())).toEqual([
      ["الاسم", "", "النوع"],
      ["كلية الهندسة & التكنولوجيا", "", "كلية", "204"],
      [],
      ["إدارة الجودة", "", "إدارة"],
    ]);
  });
  it("reads back what the export writes", () => {
    const file = buildXlsx({ sheetName: "x", header: ["أ", "ب"], rows: [["=1+1", 5]] });
    expect(readFirstSheet(file)).toEqual([["أ", "ب"], ["'=1+1", "5"]]);
  });
  it("refuses files that are not xlsx", () => {
    expect(() => readFirstSheet(strToU8("name,type\nx,y"))).toThrow(XlsxError);
    expect(() => readFirstSheet(new Uint8Array(3 * 1024 * 1024))).toThrow("2 ميجابايت");
  });
  it("decodes XML entities and column letters", () => {
    expect(decodeXml("&lt;a&gt; &#1605;&#x0631; &quot;")).toBe('<a> مر "');
    expect(["A1", "Z9", "AA10", "AB2"].map(columnIndex)).toEqual([0, 25, 26, 27]);
  });
});

describe("parseRows", () => {
  it("finds columns by header in any order and skips empty rows", () => {
    const rows = parseRows(IMPORT_DEFS.org_units, [["النوع *", "الاسم *"], ["كلية", "كلية الطب"], ["", ""], ["اداره", "إدارة المشتريات"], ["قسم", "x"]]);
    expect(rows).toEqual([
      { row: 2, data: { name: "كلية الطب", type: "college" }, error: null },
      { row: 4, data: { name: "إدارة المشتريات", type: "administration" }, error: null },
      { row: 5, data: { name: "x", type: null }, error: "الاسم بين 2 و200 حرف." },
    ]);
  });
  it("names missing required columns", () => {
    expect(() => parseRows(IMPORT_DEFS.users, [["الاسم الكامل", "الدور"], ["a", "b"]])).toThrow("«البريد الإلكتروني»");
  });
  it("refuses an empty file and too many rows", () => {
    expect(() => parseRows(IMPORT_DEFS.org_units, [["الاسم", "النوع"]])).toThrow("لا يحتوي على بيانات");
    const many = [["الاسم", "النوع"], ...Array.from({ length: 1001 }, (_, i) => [`كلية ${i}`, "كلية"])];
    expect(() => parseRows(IMPORT_DEFS.org_units, many)).toThrow("1000");
  });
});

describe("places rows", () => {
  const head = IMPORT_DEFS.places.columns.map((c) => c.header);
  const one = (cells: string[]) => parseRows(IMPORT_DEFS.places, [head, cells])[0];
  it("normalizes codes, types and numbers", () => {
    expect(one(["eng", "مبنى الهندسة", "تعليمي", "", "الأول", "1", "قاعة 204", "قاعة", "204"])).toEqual({
      row: 2,
      data: { building_code: "ENG", building_name: "مبنى الهندسة", building_type: "educational", org_unit: null, floor: "الأول", level: 1, name: "قاعة 204", type: "lecture_hall", number: "204" },
      error: null,
    });
    expect(one(["ADM", "المبنى الإداري", "", "", "الأرضي", "", "جهاز شؤون الطلاب", "محطة عمل", ""]).data).toMatchObject({ level: 0, type: "workstation", number: null, building_type: null });
  });
  it("explains bad values", () => {
    expect(one(["1ENG", "x y", "", "", "f", "", "n", "مكتب", ""]).error).toContain("كود المبنى");
    expect(one(["ENG", "مبنى", "سكني", "", "f", "", "n", "مكتب", ""]).error).toContain("نوع المبنى");
    expect(one(["ENG", "مبنى", "", "", "f", "", "n", "مخزن", ""]).error).toContain("نوع الموقع");
    expect(one(["ENG", "مبنى", "", "", "f", "3.5", "n", "مكتب", ""]).error).toContain("رقم الدور");
    expect(one(["ENG", "مبنى", "", "", "f", "", "n", "مكتب", "2 04"]).error).toContain("رقم الموقع");
  });
});

describe("users rows", () => {
  const head = IMPORT_DEFS.users.columns.map((c) => c.header);
  const one = (cells: string[]) => parseRows(IMPORT_DEFS.users, [head, cells])[0];
  it("accepts Arabic role names and restores the phone's leading zero", () => {
    expect(one(["أحمد علي محمد", "Ahmed@Example.com", "1012345678", "مقدم البلاغ", "كلية الطب", ""])).toEqual({
      row: 2,
      data: { full_name: "أحمد علي محمد", email: "ahmed@example.com", phone: "01012345678", role: "reporter", org_unit: "كلية الطب", department: null },
      error: null,
    });
    expect(one(["سارة فني", "s@example.com", "", "فني", "", "الصيانة"]).data.role).toBe("technician");
  });
  it("requires a college for reporters and a known role", () => {
    expect(one(["أحمد علي", "a@example.com", "", "مقدم البلاغ", "", ""]).error).toBe("الكلية أو الإدارة إلزامية لمقدم البلاغ.");
    expect(one(["أحمد علي", "a@example.com", "", "مدير", "", ""]).error).toContain("الدور غير معروف");
    expect(one(["أحمد علي", "not-an-email", "", "الفني", "", ""]).error).toBe("البريد الإلكتروني غير صحيح.");
  });
  it("fixPhone only touches Egyptian mobiles missing their zero", () => {
    expect(["1012345678", "01012345678", "0552345678", "+201012345678", "12-3"].map(fixPhone)).toEqual([
      "01012345678", "01012345678", "0552345678", "+201012345678", "123",
    ]);
  });
});
