import { strFromU8, unzipSync } from "fflate";

/** Limits that keep a hostile file (zip bomb, huge sheet) from exhausting the server. */
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_PART_BYTES = 30 * 1024 * 1024;
const MAX_ROWS = 2000;
const MAX_COLS = 40;

export class XlsxError extends Error {}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Text of every <t> inside an element (rich text runs are joined). */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1])).join("");

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];

/** "C12" -> column index 2. */
export function columnIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/**
 * Reads the first worksheet of an .xlsx file into rows of trimmed strings (row 0 = header).
 * Only the parts needed are unzipped, each under a size cap; formulas are never evaluated (the
 * cached value, if any, is read as text).
 */
export function readFirstSheet(bytes: Uint8Array): string[][] {
  if (bytes.length > MAX_FILE_BYTES) throw new XlsxError("الملف أكبر من 2 ميجابايت.");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new XlsxError("الملف ليس ملف Excel (‎.xlsx).");
  let parts: Record<string, Uint8Array>;
  try {
    parts = unzipSync(bytes, {
      filter: (f) =>
        (f.name === "xl/workbook.xml" || f.name === "xl/_rels/workbook.xml.rels" || f.name === "xl/sharedStrings.xml" ||
          /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name)) &&
        f.originalSize <= MAX_PART_BYTES,
    });
  } catch {
    throw new XlsxError("تعذر فتح الملف. احفظه من Excel بصيغة ‎.xlsx وحاول مرة أخرى.");
  }
  for (const p of Object.values(parts)) if (p.length > MAX_PART_BYTES) throw new XlsxError("الملف كبير جدًا.");

  const workbook = parts["xl/workbook.xml"] ? strFromU8(parts["xl/workbook.xml"]) : "";
  const rels = parts["xl/_rels/workbook.xml.rels"] ? strFromU8(parts["xl/_rels/workbook.xml.rels"]) : "";
  const firstSheet = workbook.match(/<sheet\s[^>]*>/)?.[0];
  const rid = firstSheet ? attr(firstSheet, "r:id") : undefined;
  const rel = rid ? [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, "Id") === rid) : undefined;
  const target = rel ? attr(rel, "Target")?.replace(/^\/?(xl\/)?/, "xl/") : undefined;
  const sheetBytes = (target && parts[target]) || parts["xl/worksheets/sheet1.xml"];
  if (!sheetBytes) throw new XlsxError("لم يتم العثور على ورقة بيانات في الملف.");

  const shared = parts["xl/sharedStrings.xml"]
    ? [...strFromU8(parts["xl/sharedStrings.xml"]).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
    : [];

  const rows: string[][] = [];
  for (const rowMatch of strFromU8(sheetBytes).matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const r = Number(attr(rowMatch[0].slice(0, rowMatch[0].indexOf(">") + 1), "r")) || rows.length + 1;
    if (r > MAX_ROWS + 1) throw new XlsxError(`الملف فيه أكثر من ${MAX_ROWS} صف.`);
    const cells: string[] = [];
    for (const c of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const open = `<c${c[1]}>`;
      const col = columnIndex(attr(open, "r") ?? "");
      if (col < 0 || col >= MAX_COLS) continue;
      const body = c[2] ?? "";
      const type = attr(open, "t");
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = "";
      if (type === "s") value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = textOf(body);
      else if (v !== undefined) value = decodeXml(v);
      cells[col] = value.replace(/\s+/g, " ").trim();
    }
    rows[r - 1] = Array.from({ length: cells.length }, (_, i) => cells[i] ?? "");
  }
  return Array.from({ length: rows.length }, (_, i) => rows[i] ?? []);
}
