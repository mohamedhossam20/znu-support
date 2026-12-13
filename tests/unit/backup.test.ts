import { createHash, randomBytes } from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  BACKUP_FILE_PATTERN,
  BackupError,
  backupFileName,
  buildBackup,
  chunkRows,
  readBackup,
  type DatabaseDump,
} from "@/lib/backup/format";

const key = randomBytes(32).toString("base64");
const dump: DatabaseDump = {
  schema_version: "20261213000011",
  auth_version: "20261116120000",
  tables: [
    { name: "auth.users", columns: ["id", "encrypted_password"], rows: [{ id: "u1", encrypted_password: "$2a$10$hash" }] },
    { name: "public.tickets", columns: ["id", "description"], rows: [{ id: "t1", description: "طابعة لا تعمل" }, { id: "t2", description: null }] },
  ],
};
const build = () => buildBackup(dump, { key, appVersion: "0.7.0", createdBy: "مشرف" });

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(BackupError);
    expect((e as BackupError).code).toBe(code);
    return;
  }
  throw new Error("expected a BackupError");
}

describe("backup file", () => {
  it("round-trips every table, row and column", () => {
    const { bytes, manifest, checksum } = build();
    const back = readBackup(bytes, key);
    expect(back.checksum).toBe(checksum);
    expect(back.manifest).toEqual(manifest);
    expect(back.tables).toEqual(dump.tables);
    expect(manifest.counts).toEqual({ "auth.users": 1, "public.tickets": 2 });
  });

  it("keeps the data encrypted: no hash or text in the file", () => {
    const { bytes } = build();
    const text = Buffer.from(bytes).toString("latin1");
    expect(text).not.toContain("$2a$10$hash");
    expect(Buffer.from(bytes).includes(Buffer.from("طابعة"))).toBe(false);
  });

  it("refuses a damaged file", () => {
    const { bytes } = build();
    const outer = unzipSync(bytes);
    outer["data.enc"][40] ^= 0xff;
    expectCode(() => readBackup(zipSync(outer, { level: 0 }), key), "damaged");
  });

  it("refuses a changed file whose checksum was also changed (GCM tag)", () => {
    const { bytes } = build();
    const outer = unzipSync(bytes);
    outer["data.enc"][40] ^= 0xff;
    const manifest = JSON.parse(strFromU8(outer["manifest.json"]));
    manifest.data_sha256 = createHash("sha256").update(outer["data.enc"]).digest("hex");
    outer["manifest.json"] = strToU8(JSON.stringify(manifest));
    expectCode(() => readBackup(zipSync(outer, { level: 0 }), key), "wrong_key");
  });

  it("refuses a backup made with another server's key", () => {
    expectCode(() => readBackup(build().bytes, randomBytes(32).toString("base64")), "wrong_key");
  });

  it("refuses a file that is not a backup", () => {
    expectCode(() => readBackup(strToU8("hello"), key), "not_backup");
    expectCode(() => readBackup(zipSync({ "a.txt": strToU8("x") }), key), "not_backup");
  });

  it("needs a 32-byte key", () => {
    expect(() => buildBackup(dump, { key: "c2hvcnQ=", appVersion: "0", createdBy: "x" })).toThrow(/32 random bytes/);
  });
});

describe("helpers", () => {
  it("splits rows into chunks", () => {
    expect(chunkRows([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkRows([], 2)).toEqual([]);
  });

  it("names files in Cairo time, and only such names are accepted", () => {
    const name = backupFileName(new Date("2026-12-13T06:30:05Z"));
    expect(name).toBe("znu-backup-2026-12-13-083005.zip");
    expect(BACKUP_FILE_PATTERN.test(name)).toBe(true);
    expect(BACKUP_FILE_PATTERN.test("znu-backup-2026-12-13-083005-2.zip")).toBe(true);
    expect(BACKUP_FILE_PATTERN.test("../.env.local")).toBe(false);
    expect(BACKUP_FILE_PATTERN.test("znu-backup-2026-12-13-083005.zip/../x")).toBe(false);
  });
});
