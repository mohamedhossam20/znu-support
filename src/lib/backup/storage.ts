import "server-only";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { BACKUP_FILE_PATTERN } from "@/lib/backup/format";

// Backups live on the server's disk (IMP-07), in BACKUP_DIR (a Docker volume in production),
// never inside the app folder that gets replaced on deploy. Only names that match our own
// pattern are ever opened, so a request can never reach another file.

const UPLOAD_PATTERN = /^[0-9a-f-]{36}\.zip$/;

function root(): string {
  return path.resolve(/* turbopackIgnore: true */ process.env.BACKUP_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "backups"));
}

function filePath(name: string): string {
  if (!BACKUP_FILE_PATTERN.test(name)) throw new Error("invalid backup file name");
  return path.join(/* turbopackIgnore: true */ root(), name);
}

function uploadPath(id: string): string {
  const name = `${id}.zip`;
  if (!UPLOAD_PATTERN.test(name)) throw new Error("invalid upload id");
  return path.join(/* turbopackIgnore: true */ root(), "uploads", name);
}

export async function saveBackup(name: string, bytes: Uint8Array): Promise<void> {
  await mkdir(root(), { recursive: true, mode: 0o700 });
  // "wx": never overwrite an existing backup.
  await writeFile(filePath(name), bytes, { flag: "wx", mode: 0o600 });
}

export const readBackupFile = async (name: string) => new Uint8Array(await readFile(filePath(name)));

export async function backupExists(name: string): Promise<boolean> {
  try {
    return (await stat(filePath(name))).isFile();
  } catch {
    return false;
  }
}

export const removeBackup = (name: string) => rm(filePath(name), { force: true });

/** An uploaded file waiting for the admin's confirmation (kept until restored or cancelled). */
export async function saveUpload(id: string, bytes: Uint8Array): Promise<void> {
  await mkdir(path.join(/* turbopackIgnore: true */ root(), "uploads"), { recursive: true, mode: 0o700 });
  await writeFile(uploadPath(id), bytes, { mode: 0o600 });
}

export const readUpload = async (id: string) => new Uint8Array(await readFile(uploadPath(id)));

export const removeUpload = (id: string) => rm(uploadPath(id), { force: true });

/** Removes every upload still waiting (only one restore can be open at a time). */
export const clearUploads = () => rm(path.join(/* turbopackIgnore: true */ root(), "uploads"), { recursive: true, force: true });
