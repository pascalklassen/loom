// Going back to a backup, in two steps. While Loom still runs, a copy of the
// backup is made ready beside the database: checked, updated to this Loom's
// tables, and brought in line with what is there today. Whatever can go wrong
// goes wrong here, and changes nothing. Once nothing has the database open, the
// copy takes its place.

import { existsSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { copyFileAtomic, moveFile } from "../atomic-file.ts";
import {
  attachmentPath,
  attachmentsDir,
  copyAttachment,
  isWhole,
} from "../attachments/attachment-files.ts";
import { removeDatabaseFiles } from "../db/cache-database.ts";
import { openDatabase, type Database } from "../db/database.ts";
import { databaseFile, loomMigrations } from "../db/stores.ts";
import { carrySignIns } from "../devices/devices.ts";
import { sharedAttachmentsDir } from "./backup-attachments.ts";
import { BackupError, inWords, isDamage } from "./backup-error.ts";
import { backupVersion, checkBackupFile } from "./backup-files.ts";
import { settleWorkspaces, unknownWorktrees, type WorktreeOnDisk } from "./restored-work.ts";

/** Beside the database, so taking its place is one rename. */
const stagedFile = `${databaseFile}.restoring`;

/** What a restore leaves as it is today. */
export interface Present {
  /** Holds the Devices signed in now. */
  signIns: Database;
  /** The Worktrees that are there now. */
  worktrees: (restored: Database) => WorktreeOnDisk[] | Promise<WorktreeOnDisk[]>;
}

export interface StagedRestore {
  /** How many Workspaces are closed in it, because their Worktree is gone. */
  closed: number;
  /** Worktrees that are there, but not in it. */
  worktrees: WorktreeOnDisk[];
}

/**
 * Makes the backup at the first of `paths` that opens ready to take the
 * database's place. Refuses with a `BackupError`.
 */
export async function stageBackup(
  dataDir: string,
  paths: readonly string[],
  present: Present,
  now: number,
): Promise<StagedRestore> {
  let refusal: unknown = new BackupError("invalid", "That backup isn't there any more.");
  const copies = [...new Set(paths.map((path) => join(dirname(path), sharedAttachmentsDir)))];
  for (const path of paths) {
    try {
      return await stage(dataDir, path, copies, present, now);
    } catch (error) {
      refusal = error;
      await removeStaged(dataDir);
    }
  }
  if (refusal instanceof BackupError) throw refusal;
  throw new BackupError(
    "invalid",
    isDamage(refusal)
      ? "This backup is damaged and doesn't open. Try another one."
      : `Loom couldn't read this backup. ${inWords(refusal)}`,
  );
}

/** Makes an empty Loom ready to take the database's place. */
export async function stageEmpty(dataDir: string, signIns: Database): Promise<void> {
  await removeStaged(dataDir);
  const db = openStaged(dataDir);
  try {
    db.write((tx) => carrySignIns(signIns, tx));
  } finally {
    db.close();
  }
}

async function stage(
  dataDir: string,
  from: string,
  copies: readonly string[],
  present: Present,
  now: number,
): Promise<StagedRestore> {
  if (backupVersion(from) > loomMigrations().length) {
    throw new BackupError(
      "invalid",
      "This backup is from a newer Loom, and this one can't read all of it. Update Loom, then restore it.",
    );
  }
  await removeStaged(dataDir);
  await copyFileAtomic(from, join(dataDir, stagedFile), checkBackupFile);
  const db = openStaged(dataDir);
  try {
    db.write((tx) => carrySignIns(present.signIns, tx));
    await bringAttachments(dataDir, db, copies);
    const closed = await settleWorkspaces(db, now);
    return { closed, worktrees: await unknownWorktrees(db, await present.worktrees(db)) };
  } finally {
    db.close();
  }
}

/**
 * Brings back the Attachments a restored database names and that aren't there, or
 * not whole. Those that came after it stay. One that no backup has is left out: its
 * Page says that it is missing.
 */
async function bringAttachments(
  dataDir: string,
  db: Database,
  copies: readonly string[],
): Promise<void> {
  const folder = join(dataDir, attachmentsDir);
  for (const { id } of db.all<{ id: string }>("SELECT id FROM attachments")) {
    if (await isWhole(attachmentPath(folder, id), id)) continue;
    await mkdir(folder, { recursive: true });
    await copyAttachment(id, copies, folder);
  }
}

const openStaged = (dataDir: string) =>
  openDatabase({ path: join(dataDir, stagedFile), migrations: loomMigrations() });

/** Who signed in or out while Loom was stopping counts too. Nothing has the database open. */
export function carryLastSignIns(dataDir: string): void {
  const present = openDatabase({
    path: join(dataDir, databaseFile),
    migrations: loomMigrations(),
  });
  try {
    const staged = openStaged(dataDir);
    try {
      staged.write((tx) => carrySignIns(present, tx));
    } finally {
      staged.close();
    }
  } finally {
    present.close();
  }
}

/** Removes what a restore that didn't happen, or a crash, left behind. */
export async function removeStaged(dataDir: string): Promise<void> {
  removeDatabaseFiles(join(dataDir, stagedFile));
}

/**
 * Gives the staged database its place, while nothing has the old one open. A
 * damaged one is kept under another name (`keepAs`), with the changes SQLite
 * had yet to put into it; returns where, or null.
 */
export async function putInPlace(dataDir: string, keepAs: Date | null): Promise<string | null> {
  const path = join(dataDir, databaseFile);
  let kept: string | null = null;
  if (keepAs) {
    const stamp = keepAs.toISOString().slice(0, 19).replaceAll(":", "-");
    const aside = `${path}.damaged-${stamp}Z`;
    // The database last: until it is gone, a crash leaves Loom where it was.
    for (const suffix of ["-shm", "-wal", "-journal", ""]) {
      if (!existsSync(path + suffix)) continue;
      await moveFile(path + suffix, aside + suffix);
      if (suffix === "") kept = aside;
    }
  } else {
    // Before the new one comes: SQLite would play an old `-wal` into it.
    for (const suffix of ["-shm", "-wal", "-journal"]) await rm(path + suffix, { force: true });
  }
  await moveFile(join(dirname(path), stagedFile), path);
  return kept;
}
