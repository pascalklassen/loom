// What the backups refuse, and why something failed, in words for the person.

import { t } from "@loom/language";
import { DamagedBackupError } from "./backup-files.ts";
import { saidBy, SpokenError } from "../settings/spoken-error.ts";

/** A request the server refuses, with a message fit to show the person. */
export class BackupError extends SpokenError {
  override name = "BackupError";
  readonly reason: "invalid" | "conflict";

  constructor(reason: BackupError["reason"], say: () => string) {
    super(say);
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

/** Whether it failed because a file or its folder isn't there. */
export const isGone = (error: unknown): boolean =>
  ["ENOENT", "ENOTDIR"].includes((error as { code?: string }).code ?? "");

/** Why something failed, as a sentence for the person, in the language that is spoken. */
export function inWords(error: unknown): string {
  const { code, errcode } = error as { code?: string; errcode?: number };
  if (isGone(error)) return t("server.failed.folderGone");
  // 13 is SQLite's own word for a full disk.
  if (code === "ENOSPC" || errcode === 13) return t("server.failed.diskFull");
  if (code === "EACCES" || code === "EPERM" || code === "EROFS") {
    return t("server.failed.notAllowed");
  }
  const message = saidBy(error);
  return /[.!?]$/.test(message) ? message : `${message}.`;
}
