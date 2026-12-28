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
  /** In a sentence, why the newest backup isn't in the folder; null when it is. */
  problem: z.string().nullable(),
  /** For how many days the folder has gone without, from 7 on; null before that. */
  lateDays: z.int().positive().nullable(),
});
export type SecondCopy = z.infer<typeof secondCopy>;

export const backupStatus = z.object({
  /** What Loom is doing: making a backup, or copying one into the folder. */
  doing: z.enum(["making", "copying"]).nullable(),
  /** When the newest backup was made; null before the first. */
  madeAt: z.int().nullable(),
  /** In a sentence, why the last try to make one failed; null once one worked. */
  failure: z.string().nullable(),
  /** Null until the person picks a folder. */
  secondCopy: secondCopy.nullable(),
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
});
