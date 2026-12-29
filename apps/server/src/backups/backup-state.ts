// What Loom has to remember about its backups lies in a file beside them, not
// in the database: a restore must not turn it back, and it is still there when
// the database isn't.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { restoredBackup } from "@loom/contract";
import { z } from "zod";
import { writeFileAtomic } from "../atomic-file.ts";

const backupState = z.object({
  /** The folder the person picked for the second copy. */
  folder: z.string().min(1).nullable(),
  /** When a backup was last copied into it. */
  copiedAt: z.number().nullable(),
  /** When Loom last found the newest backup in it, or the person picked it. */
  goodAt: z.number(),
  /** Names of the backups Loom made beside the database: only these does it remove. */
  made: z.array(z.string()),
  /** The same for each folder that got copies, by its path. */
  copied: z.record(z.string(), z.array(z.string())),
  /** When every Attachment was last read and compared with its name. */
  checkedAt: z.number().default(0),
  /** When Loom last went back to a backup. */
  restoredAt: z.number().nullable().default(null),
  /** What came of it, until the person has seen it. */
  restored: restoredBackup.nullable().default(null),
});
export type BackupState = z.infer<typeof backupState>;

const stateFile = "backups.json";

export async function readBackupState(dir: string): Promise<BackupState> {
  const empty = backupState.parse({
    folder: null,
    copiedAt: null,
    goodAt: 0,
    made: [],
    copied: {},
  });
  const text = await readFile(join(dir, stateFile), "utf8").catch(() => null);
  if (text === null) return empty;
  try {
    return backupState.parse(JSON.parse(text));
  } catch (error) {
    console.error(`[backups] ${join(dir, stateFile)} can't be read:`, error);
    return empty;
  }
}

export async function writeBackupState(dir: string, state: BackupState): Promise<void> {
  await writeFileAtomic(join(dir, stateFile), `${JSON.stringify(state, null, 2)}\n`);
}
