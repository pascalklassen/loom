// Backups: copies of everything in Loom, beside its database and, once the
// person picked a folder, a second time in there.

import { z } from "zod";
import { liveOutput } from "./live.ts";
import { defineContract, procedure } from "./procedure.ts";

export const secondCopy = z.object({
  /** The folder the person picked, as an absolute path on the server. */
  folder: z.string().min(1),
  /** When the folder last got a backup; null before the first. */
  copiedAt: z.int().nullable(),
  /**
   * In a sentence, why the newest backup isn't in the folder; once that is
   * late, why nothing new came. Null while the folder has the newest one.
   */
  problem: z.string().nullable(),
  /** For how many days the folder has gone without, from 7 on; null before that. */
  lateDays: z.int().positive().nullable(),
});
export type SecondCopy = z.infer<typeof secondCopy>;

/** A backup as it lies in a folder. */
export const backupFile = z.object({
  name: z.string().min(1),
  madeAt: z.int(),
  /** In bytes. */
  size: z.int().nonnegative(),
});
export type BackupFile = z.infer<typeof backupFile>;

/** One of Loom's own backups, and where it lies: beside the database, in the picked folder, or both. */
export const keptBackup = backupFile.extend({
  places: z.array(z.enum(["beside", "second-copy"])).min(1),
});
export type KeptBackup = z.infer<typeof keptBackup>;

export const databaseTrouble = z.object({
  /** The database can't be read, or it isn't there although Loom has backups. */
  kind: z.enum(["damaged", "missing"]),
  /** Where the database lies, or should. */
  file: z.string().min(1),
  /** In a sentence, what is wrong with a damaged one. */
  why: z.string().nullable(),
  /** The newest backup that opens. */
  offer: backupFile.nullable(),
  /** Without an offer, why in a sentence: there is none, or none that opens. */
  noOffer: z.string().nullable(),
});
export type DatabaseTrouble = z.infer<typeof databaseTrouble>;

/** What came of a restore, for the person to read once. */
export const restoredBackup = z.object({
  /** When the backup was made: Loom is as it was then. */
  madeAt: z.int(),
  /** How many Workspaces show as closed now, because their Worktree is gone. */
  closed: z.int().nonnegative(),
  /** Worktrees that are there, but that the backup doesn't know. */
  worktrees: z.array(z.object({ path: z.string(), branch: z.string().nullable() })),
  /** Where the damaged database lies now, if there was one. */
  damagedFile: z.string().nullable(),
});
export type RestoredBackup = z.infer<typeof restoredBackup>;

export const backupStatus = z.object({
  /**
   * What Loom is doing: making a backup, copying one into the folder, or going
   * back to one, for which it restarts.
   */
  doing: z.enum(["making", "copying", "restoring"]).nullable(),
  /** When the newest backup was made; null before the first. */
  madeAt: z.int().nullable(),
  /** In a sentence, why the last try to make one failed; null once one worked. */
  failure: z.string().nullable(),
  /** Null until the person picks a folder. */
  secondCopy: secondCopy.nullable(),
  /** Why Loom has nothing to show but its backups; null when its database is fine. */
  trouble: databaseTrouble.nullable(),
  /** When Loom last went back to a backup. What a client knew before that is of another time. */
  restoredAt: z.int().nullable(),
  /** What came of it, until the person has seen it. */
  restored: restoredBackup.nullable(),
  /** In a sentence, why Loom couldn't go back to a backup after it had stopped for it. */
  restoreFailure: z.string().nullable(),
});
export type BackupStatus = z.infer<typeof backupStatus>;

export const backupContract = defineContract({
  /** How the backups are doing, kept live: every event is the whole status. */
  status: procedure({ permission: "read", callers: ["person"] }).output(
    liveOutput(backupStatus, backupStatus),
  ),
  /** Makes a backup now, and answers once it and its second copy are there, or failed. */
  make: procedure({ permission: "admin", callers: ["person"] }).output(backupStatus),
  /**
   * Puts the second copy into `folder` from now on, starting with the newest
   * backup. What lies in the folder before stays there. BAD_REQUEST for one
   * that isn't there, or is Loom's own.
   */
  pickFolder: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ folder: z.string().trim().min(1) }))
    .output(backupStatus),
  /** Loom's backups in both places, newest first, and why the picked folder can't be read. */
  list: procedure({ permission: "read", callers: ["person"] }).output(
    z.object({ backups: z.array(keptBackup), problem: z.string().nullable() }),
  ),
  /** The backups in any folder, newest first, such as another computer's. */
  look: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ folder: z.string().trim().min(1) }))
    .output(z.object({ folder: z.string(), backups: z.array(backupFile) })),
  /**
   * Takes all of Loom back to a backup: one in `folder`, or without it one of
   * Loom's own. Answers once the present is backed up and nothing but the
   * restart is left, which `status` follows. Until then a refusal changes
   * nothing: BAD_REQUEST for a backup that doesn't open or is from a newer
   * Loom, CONFLICT while a Workspace is being made, landed or closed.
   */
  restore: procedure({ permission: "admin", callers: ["person"] })
    .input(z.object({ name: z.string().min(1), folder: z.string().trim().min(1).optional() }))
    .output(backupStatus),
  /** The person has read what came of the restore. */
  dismissRestored: procedure({ permission: "admin", callers: ["person"] }).output(backupStatus),
  /**
   * With a database that is damaged or gone, and no backup that opens: starts
   * with an empty Loom. The damaged file stays.
   */
  startEmpty: procedure({ permission: "admin", callers: ["person"] }).output(backupStatus),
});
