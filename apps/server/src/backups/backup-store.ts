// The files of the backups: those beside the database, in `backups/` of the
// data folder, and their copies in the folder the person picked. Nothing old
// is removed before the new one is there and checked, and nothing Loom didn't
// make is removed at all. One call at a time: backups.ts sees to it.

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  backupNameAt,
  copyBackupFile,
  makeBackupFile,
  readBackups,
  removeBackupFiles,
  type BackupFile,
} from "./backup-files.ts";
import { readBackupState, writeBackupState, type BackupState } from "./backup-state.ts";
import { backupsToKeep, dayOf } from "./retention.ts";

/** Where they lie in the data folder. */
export const backupsDir = "backups";

export class BackupStore {
  readonly dir: string;
  #state: BackupState;
  /** Those beside the database, newest first. */
  #backups: BackupFile[];

  private constructor(dir: string, state: BackupState, backups: BackupFile[]) {
    this.dir = dir;
    this.#state = state;
    this.#backups = backups;
  }

  static async open(dataDir: string): Promise<BackupStore> {
    const dir = join(dataDir, backupsDir);
    const backups = await readBackups(dir).catch(() => []);
    return new BackupStore(dir, await readBackupState(dir), backups);
  }

  get backups(): readonly BackupFile[] {
    return this.#backups;
  }

  get state(): Readonly<BackupState> {
    return this.#state;
  }

  /**
   * Adds a backup made at `now`: `copy` writes the database into a new file.
   * With `onlyIfChanged`, one that is the same as the newest isn't kept.
   * Then removes those whose time is up.
   */
  async add(
    now: number,
    copy: (path: string) => Promise<void>,
    options: { onlyIfChanged?: boolean } = {},
  ): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const before = this.#state.made;
    let at = now;
    while (this.#backups.some(({ name }) => name === backupNameAt(at))) at += 1000;
    const name = backupNameAt(at);
    // Noted first, so what a crash leaves is known as Loom's.
    await this.#change({ made: [...before, name] });
    const newest = this.#backups[0];
    const unlessLike = options.onlyIfChanged && newest ? join(this.dir, newest.name) : undefined;
    let added = false;
    try {
      added = await makeBackupFile(join(this.dir, name), copy, unlessLike);
    } finally {
      if (!added) await this.#change({ made: before });
    }
    this.#backups = await readBackups(this.dir);
    if (added) await this.#change({ made: await thinOut(this.dir, this.#state.made, now) });
  }

  /** Puts the copies into `folder` from now on. */
  async pickFolder(folder: string, now: number): Promise<void> {
    await this.#change({ folder, copiedAt: null, goodAt: now });
  }

  /** Whether the picked folder lacks the newest backup. Throws when it can't be read. */
  async copyIsDue(): Promise<boolean> {
    const { folder } = this.#state;
    const newest = this.#backups[0];
    if (!folder || !newest) return false;
    return !(await readBackups(folder)).some(({ name }) => name === newest.name);
  }

  /** Copies the newest backup into the picked folder, then removes copies whose time is up. */
  async copyNewest(now: number): Promise<void> {
    const { folder } = this.#state;
    const newest = this.#backups[0];
    if (!folder || !newest) return;
    const copied = [...(this.#state.copied[folder] ?? []), newest.name];
    await this.#change({ copied: { ...this.#state.copied, [folder]: [...new Set(copied)] } });
    await copyBackupFile(join(this.dir, newest.name), folder);
    const left = await thinOut(folder, copied, now);
    await this.#change({
      copiedAt: now,
      goodAt: now,
      copied: { ...this.#state.copied, [folder]: left },
    });
  }

  /** Notes that the picked folder has the newest backup; once a day is enough. */
  async copyIsGood(now: number): Promise<void> {
    if (dayOf(this.#state.goodAt) !== dayOf(now)) await this.#change({ goodAt: now });
  }

  async #change(change: Partial<BackupState>): Promise<void> {
    const next = { ...this.#state, ...change };
    await writeBackupState(this.dir, next);
    this.#state = next;
  }
}

/**
 * Removes from `folder` the backups among `names` whose time is up; returns
 * the names of the others, those that aren't there included: the disk may only
 * be away. One that can't be removed now is tried again the next time.
 */
async function thinOut(folder: string, names: readonly string[], now: number): Promise<string[]> {
  const ours = new Set(names);
  const backups = (await readBackups(folder)).filter(({ name }) => ours.has(name));
  const keep = backupsToKeep(backups, now);
  const old = new Set(backups.filter((backup) => !keep.has(backup)).map(({ name }) => name));
  try {
    await removeBackupFiles(folder, old);
  } catch (error) {
    console.error(`[backups] An old backup in ${folder} can't be removed:`, error);
    return [...ours];
  }
  return [...ours].filter((name) => !old.has(name));
}
