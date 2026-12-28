// What the backups refuse, and why something failed, in words for the person.

import { DamagedBackupError } from "./backup-files.ts";

/** A request the server refuses, with a message fit to show the person. */
export class BackupError extends Error {
  override name = "BackupError";
  readonly reason: "invalid" | "conflict";

  constructor(reason: BackupError["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}

/** SQLite's own words for a file it can't make sense of: damaged, or no database at all. */
const damageCodes = new Set([11, 26]);

/** Whether `error` says that a database is damaged, and not that it can't be reached. */
export function isDamage(error: unknown): boolean {
  if (error instanceof DamagedBackupError) return true;
  const { errcode, cause } = (error ?? {}) as { errcode?: number; cause?: unknown };
  // The low byte names the kind, the rest its details.
  if (errcode !== undefined && damageCodes.has(errcode & 0xff)) return true;
  return cause !== undefined && isDamage(cause);
}

export const folderGone = "The folder isn't there.";

/** Why something failed, as a sentence for the person. */
export function inWords(error: unknown): string {
  const { code, errcode } = error as { code?: string; errcode?: number };
  if (code === "ENOENT" || code === "ENOTDIR") return folderGone;
  // 13 is SQLite's own word for a full disk.
  if (code === "ENOSPC" || errcode === 13) return "The disk is full.";
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return "Loom isn't allowed to write there.";
  }
  const message = error instanceof Error ? error.message : String(error);
  return /[.!?]$/.test(message) ? message : `${message}.`;
}
