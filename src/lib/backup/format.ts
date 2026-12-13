// The backup file (Planning §20.2, IMP-08). No server-only import on purpose: the restore drill
// script (scripts/backup-drill.mts) runs it directly with Node.
//
//   znu-backup-2026-12-13-083000.zip
//   ├── manifest.json   plain: format, dates, versions, row counts, key id, SHA-256 of data.enc
//   └── data.enc        AES-256-GCM (12-byte IV | ciphertext | 16-byte tag) of an inner ZIP:
//                       index.json (tables, columns, SHA-256 of each) + tables/<schema.table>.json
//
// The outer SHA-256 catches a damaged file; the GCM tag proves the data was made with this
// server's key and was not changed; the inner SHA-256 checks every table after decryption.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const BACKUP_FORMAT = "znu-backup";
export const BACKUP_FORMAT_VERSION = 1;
/** Largest backup file accepted for a restore upload. */
export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;
const MAX_INNER_BYTES = 2 * 1024 * 1024 * 1024 - 1;

export type TableDump = { name: string; columns: string[]; rows: Record<string, unknown>[] };
export type DatabaseDump = { schema_version: string; auth_version: string; tables: TableDump[] };

export type BackupManifest = {
  format: string;
  format_version: number;
  created_at: string;
  created_by: string;
  app_version: string;
  schema_version: string;
  auth_version: string;
  key_id: string;
  data_sha256: string;
  counts: Record<string, number>;
};

type IndexEntry = { name: string; columns: string[]; rows: number; sha256: string };

export type BackupErrorCode = "not_backup" | "damaged" | "wrong_key" | "too_large";

const MESSAGES: Record<BackupErrorCode, string> = {
  not_backup: "الملف ليس نسخة احتياطية من هذا النظام.",
  damaged: "الملف تالف أو تم تعديله (فشل فحص السلامة SHA-256).",
  wrong_key: "النسخة مشفّرة بمفتاح غير مفتاح هذا السيرفر، أو تم تعديلها.",
  too_large: "حجم الملف أكبر من الحد المسموح (200 ميجابايت).",
};

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode) {
    super(MESSAGES[code]);
    this.code = code;
  }
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** The 32-byte key from BACKUP_ENCRYPTION_KEY (base64), and a short id that names it in the manifest. */
export function parseKey(base64: string | undefined): { key: Buffer; id: string } {
  const key = Buffer.from(base64 ?? "", "base64");
  if (key.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 random bytes in base64 (openssl rand -base64 32)");
  return { key, id: sha256(key).slice(0, 12) };
}

/** Table name -> number of rows. */
export const countRows = (dump: DatabaseDump) =>
  Object.fromEntries(dump.tables.map((t) => [t.name, t.rows.length]));

export function buildBackup(
  dump: DatabaseDump,
  opts: { key: string | undefined; appVersion: string; createdBy: string; createdAt?: Date },
): { bytes: Uint8Array; manifest: BackupManifest; checksum: string } {
  const { key, id } = parseKey(opts.key);
  const files: Record<string, Uint8Array> = {};
  const index: IndexEntry[] = [];
  for (const t of dump.tables) {
    const data = strToU8(JSON.stringify(t.rows));
    files[`tables/${t.name}.json`] = data;
    index.push({ name: t.name, columns: t.columns, rows: t.rows.length, sha256: sha256(data) });
  }
  files["index.json"] = strToU8(JSON.stringify({ schema_version: dump.schema_version, tables: index }));
  const inner = zipSync(files, { level: 6 });

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([iv, cipher.update(inner), cipher.final(), cipher.getAuthTag()]);

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    format_version: BACKUP_FORMAT_VERSION,
    created_at: (opts.createdAt ?? new Date()).toISOString(),
    created_by: opts.createdBy,
    app_version: opts.appVersion,
    schema_version: dump.schema_version,
    auth_version: dump.auth_version,
    key_id: id,
    data_sha256: sha256(encrypted),
    counts: countRows(dump),
  };
  const bytes = zipSync(
    { "manifest.json": strToU8(JSON.stringify(manifest, null, 2)), "data.enc": new Uint8Array(encrypted) },
    { level: 0 },
  );
  return { bytes, manifest, checksum: sha256(bytes) };
}

/** Checks and opens a backup file. Throws BackupError with an Arabic message. */
export function readBackup(bytes: Uint8Array, keyBase64: string | undefined): {
  manifest: BackupManifest;
  checksum: string;
  tables: TableDump[];
} {
  if (bytes.length > MAX_BACKUP_BYTES) throw new BackupError("too_large");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new BackupError("not_backup");
  let outer: Record<string, Uint8Array>;
  try {
    outer = unzipSync(bytes, {
      filter: (f) => (f.name === "manifest.json" && f.originalSize < 1024 * 1024) || f.name === "data.enc",
    });
  } catch {
    throw new BackupError("damaged");
  }
  if (!outer["manifest.json"] || !outer["data.enc"]) throw new BackupError("not_backup");
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(strFromU8(outer["manifest.json"]));
  } catch {
    throw new BackupError("not_backup");
  }
  if (manifest?.format !== BACKUP_FORMAT || manifest.format_version !== BACKUP_FORMAT_VERSION) {
    throw new BackupError("not_backup");
  }
  const data = outer["data.enc"];
  if (sha256(data) !== manifest.data_sha256) throw new BackupError("damaged");

  const { key, id } = parseKey(keyBase64);
  if (manifest.key_id !== id || data.length < 28) throw new BackupError("wrong_key");
  let inner: Buffer;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(data.length - 16));
    inner = Buffer.concat([decipher.update(data.subarray(12, data.length - 16)), decipher.final()]);
  } catch {
    throw new BackupError("wrong_key");
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(inner), { filter: (f) => f.originalSize <= MAX_INNER_BYTES });
    const index = JSON.parse(strFromU8(files["index.json"])) as { schema_version: string; tables: IndexEntry[] };
    if (index.schema_version !== manifest.schema_version) throw new BackupError("damaged");
    const tables = index.tables.map((e) => {
      const raw = files[`tables/${e.name}.json`];
      if (!raw || sha256(raw) !== e.sha256) throw new BackupError("damaged");
      const rows = JSON.parse(strFromU8(raw)) as Record<string, unknown>[];
      if (!Array.isArray(rows) || rows.length !== e.rows || manifest.counts[e.name] !== e.rows) {
        throw new BackupError("damaged");
      }
      return { name: e.name, columns: e.columns, rows };
    });
    return { manifest, checksum: sha256(bytes), tables };
  } catch (e) {
    throw e instanceof BackupError ? e : new BackupError("damaged");
  }
}

/** Splits rows so no single database call carries too much. */
export function chunkRows<T>(rows: T[], size = 1000): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** znu-backup-2026-12-13-083000.zip (Cairo time). */
export function backupFileName(date = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    }).formatToParts(date).map((p) => [p.type, p.value]),
  );
  return `znu-backup-${parts.year}-${parts.month}-${parts.day}-${parts.hour}${parts.minute}${parts.second}.zip`;
}

export const BACKUP_FILE_PATTERN = /^znu-backup-\d{4}-\d{2}-\d{2}-\d{6}(-\d+)?\.zip$/;
