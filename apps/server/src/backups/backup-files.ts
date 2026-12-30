// A backup is one SQLite file named by when it was made, the same beside the
// database and in the person's folder. Each is opened and checked before it
// gets its name, so a file with the name of a backup is a good one.

import { readdir, rm, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { t } from "@loom/language";
import { copyFileAtomic, fillFileAtomic, syncFile, tempPathPrefix } from "../atomic-file.ts";
import { isFromNewerBuild } from "../db/database.ts";
import { loomMigrations } from "../db/stores.ts";
import { hashOfFile } from "../file-hash.ts";
import { integrityProblem } from "./integrity-check.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** `loom-2026-12-28T08-15-00Z.db`: the time in UTC, without the colons Windows refuses. */
const backupName = /^loom-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;

/** The files of backups in a folder, as a `.gitignore` names them; unfinished ones included. */
export const backupFilePatterns = ["loom-*.db", ".loom-*.db.*"] as const;

/** Whether a newer Loom made the backup: it has had migrations that this one doesn't know. */
export function isNewerBackup(path: string): boolean {
  return readBackupFile(path, (db) => isFromNewerBuild(db, loomMigrations()));
}

/** Reads something from a backup, which stays as it is. */
export function readBackupFile<T>(path: string, read: (db: DatabaseSync) => T): T {
  const db = openBackupFile(path);
  try {
    return read(db);
  } finally {
    db.close();
  }
}

export interface BackupFile {
  name: string;
  /** Milliseconds since the epoch, to the second. */
  madeAt: number;
}

export function backupNameAt(at: number): string {
  return `loom-${new Date(at).toISOString().slice(0, 19).replaceAll(":", "-")}Z.db`;
}

/** When the backup of that name was made, or null for a file that isn't one. */
export function madeAtOf(name: string): number | null {
  const [, day, hour, minute, second] = backupName.exec(name) ?? [];
  return day ? Date.parse(`${day}T${hour}:${minute}:${second}Z`) : null;
}

/** The backups in `folder`, newest first. Throws when the folder can't be read. */
export async function readBackups(folder: string): Promise<BackupFile[]> {
  return (await readdir(folder))
    .flatMap((name) => {
      const madeAt = madeAtOf(name);
      return madeAt === null ? [] : [{ name, madeAt }];
    })
    .toSorted((a, b) => b.madeAt - a.madeAt);
}

/** The same with their sizes in bytes. One that goes meanwhile is left out. */
export async function readBackupSizes(folder: string): Promise<(BackupFile & { size: number })[]> {
  const found = await Promise.all(
    (await readBackups(folder)).map(async (backup) => {
      const info = await stat(join(folder, backup.name)).catch(() => null);
      return info?.isFile() ? [{ ...backup, size: info.size }] : [];
    }),
  );
  return found.flat();
}

export class DamagedBackupError extends SpokenError {
  override name = "DamagedBackupError";
}

/**
 * Makes a backup at `path`: `copy` writes the database into the file it is
 * given. Resolves false, and leaves nothing, when it came out the same as the
 * backup at `unlessLike`.
 */
export async function makeBackupFile(
  path: string,
  copy: (tempPath: string) => Promise<void>,
  unlessLike?: string,
): Promise<boolean> {
  const same = new Error("Nothing changed");
  try {
    await fillFileAtomic(path, async (tempPath) => {
      await copy(tempPath);
      standAlone(tempPath);
      await checkBackupFile(tempPath);
      if (unlessLike && (await sameContent(tempPath, unlessLike))) throw same;
      await syncFile(tempPath);
    });
    return true;
  } catch (error) {
    if (error === same) return false;
    throw error;
  }
}

/** Copies a finished backup into `folder`, under its own name. */
export async function copyBackupFile(from: string, folder: string): Promise<void> {
  await copyFileAtomic(from, join(folder, basename(from)), checkBackupFile);
}

/** Opens a backup and has SQLite check all of it. Throws `DamagedBackupError`. */
export async function checkBackupFile(path: string): Promise<void> {
  const problem = await integrityProblem(addressOf(path));
  if (problem !== null)
    throw new DamagedBackupError(() => t("refused.backups.copyDamaged", { why: problem }));
  readBackupFile(path, (db) => {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'projects'").get()) {
      throw new DamagedBackupError(() => t("refused.backups.copyEmpty"));
    }
  });
}

/** Removes backups from `folder`, and unfinished files of theirs a crash left behind. */
export async function removeBackupFiles(folder: string, names: Iterable<string>): Promise<void> {
  const prefixes = [...names].map((name) => {
    return { name, unfinished: basename(tempPathPrefix(join(folder, name))) };
  });
  for (const found of await readdir(folder)) {
    if (prefixes.some(({ name, unfinished }) => found === name || found.startsWith(unfinished))) {
      await rm(join(folder, found), { force: true });
    }
  }
}

const openBackupFile = (path: string) => new DatabaseSync(addressOf(path), { readOnly: true });

/** Has SQLite read it as it lies there: without a lock, which some network drives can't give. */
function addressOf(path: string): string | URL {
  const url = pathToFileURL(path);
  // SQLite takes no address with a host in it, as a Windows share's has.
  if (url.host) return path;
  url.searchParams.set("immutable", "1");
  return url;
}

/** Out of WAL, so the file needs no other beside it and opens where nothing can be written. */
function standAlone(path: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA journal_mode = DELETE");
  } finally {
    db.close();
  }
}

async function sameContent(a: string, b: string): Promise<boolean> {
  const [infoA, infoB] = await Promise.all([stat(a), stat(b).catch(() => null)]);
  if (infoA.size !== infoB?.size) return false;
  const [hashA, hashB] = await Promise.all([hashOfFile(a), hashOfFile(b)]);
  return hashA === hashB;
}
