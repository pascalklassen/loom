// The files of the backups: those beside the database, in `backups/` of the
// data folder, and their copies in the folder the person picked. Nothing old
// is removed before the new one is there and checked, and nothing Loom didn't
// make is removed at all. One call at a time for the files: backups.ts sees to
// it. The notes about them may also change while one runs.

import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { KeptBackup, RestoredBackup } from "@loom/contract";
import { t } from "@loom/language";
import { attachmentsDir } from "../attachments/attachment-files.ts";
import { dayAt } from "../today.ts";
import {
  attachmentsNamed,
  copyAttachmentsTo,
  sharedAttachmentsDir,
  thinOutAttachments,
} from "./backup-attachments.ts";
import { inWords, isGone } from "./backup-error.ts";
import {
  backupNameAt,
  copyBackupFile,
  madeAtOf,
  makeBackupFile,
  readBackups,
  readBackupSizes,
  removeBackupFiles,
  type BackupFile,
} from "./backup-files.ts";
import { readBackupState, writeBackupState, type BackupState } from "./backup-state.ts";
import { backupsToKeep } from "./retention.ts";

/** Where they lie in the data folder. */
export const backupsDir = "backups";

export class BackupStore {
  readonly dir: string;
  /** The Attachments themselves. */
  readonly #attachments: string;
  /** For each place the newest backup it was looked after for (`keepAttachments`). */
  readonly #kept = new Map<string, string>();
  #state: BackupState;
  /** Those beside the database, newest first. */
  #backups: BackupFile[];
  #closed = false;
  /** Earlier folders being thinned out: a drive that hangs keeps only its own waiting. */
  readonly #thinning = new Map<string, Promise<void>>();
  /** For each earlier folder the day its Attachments were last thinned out. */
  readonly #thinnedOn = new Map<string, string>();
  /** Each change of the notes writes them whole, so it starts from what the one before it left. */
  #changing: Promise<void> = Promise.resolve();

  private constructor(dataDir: string, state: BackupState, backups: BackupFile[]) {
    this.dir = join(dataDir, backupsDir);
    this.#attachments = join(dataDir, attachmentsDir);
    this.#state = state;
    this.#backups = backups;
  }

  static async open(dataDir: string): Promise<BackupStore> {
    const dir = join(dataDir, backupsDir);
    const backups = await readBackups(dir).catch(() => []);
    return new BackupStore(dataDir, await readBackupState(dir), backups);
  }

  get backups(): readonly BackupFile[] {
    return this.#backups;
  }

  get state(): Readonly<BackupState> {
    return this.#state;
  }

  /**
   * Where copies lie: the picked folder, and those picked before that still hold
   * backups Loom made, or Attachments of theirs.
   */
  get folders(): string[] {
    const { folder, copied } = this.#state;
    return [...new Set([...(folder ? [folder] : []), ...Object.keys(copied)])];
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

  /** All of them, in both places, newest first, and why the picked folder can't be read. */
  async list(): Promise<{ backups: KeptBackup[]; problem: (() => string) | null }> {
    const found = new Map<string, KeptBackup>();
    let problem: (() => string) | null = null;
    const add = async (folder: string, place: KeptBackup["places"][number]) => {
      for (const backup of await readBackupSizes(folder)) {
        const same = found.get(backup.name);
        if (same) same.places.push(place);
        else found.set(backup.name, { ...backup, places: [place] });
      }
    };
    await add(this.dir, "beside").catch(() => {});
    const { folder } = this.#state;
    if (folder)
      await add(folder, "second-copy").catch((error) => (problem = () => noFolder(error)));
    const backups = [...found.values()].toSorted((a, b) => b.madeAt - a.madeAt);
    return { backups, problem };
  }

  /** Where the backup of that name may lie, the place beside the database first. */
  pathsOf(name: string): string[] {
    const { folder } = this.#state;
    return [this.dir, ...(folder ? [folder] : [])]
      .map((place) => join(place, name))
      .filter((path) => existsSync(path));
  }

  /** Notes that Loom is as it was in a backup, for the person to read once. */
  async noteRestored(restored: RestoredBackup, now: number): Promise<void> {
    await this.#change({ restored, restoredAt: now });
  }

  /** At any time: it doesn't wait for a backup that is being made, or for a copy to a drive that hangs. */
  async forgetRestored(): Promise<void> {
    if (this.#state.restored) await this.#change({ restored: null });
  }

  /** From now on another store keeps the notes; what still runs here changes them no more. */
  async close(): Promise<void> {
    this.#closed = true;
    await this.#changing;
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
    await this.#change(({ copied: noted }) => ({
      copied: { ...noted, [folder]: [...new Set(copied)] },
    }));
    await copyBackupFile(join(this.dir, newest.name), folder);
    const left = await thinOut(folder, copied, now);
    await this.#change(({ copied: noted }) => ({
      copiedAt: now,
      goodAt: now,
      copied: { ...noted, [folder]: left },
    }));
  }

  /**
   * Removes the copies in folders picked before that would be gone by now had
   * the copies gone on there, and the Attachments that no backup there names
   * then: a deleted Page isn't to stay in them for good, nor its pictures. A
   * folder that can't be reached is tried again the next time. Unlike the rest
   * here, it may run while something else does.
   */
  async thinOutEarlier(now: number): Promise<void> {
    const earlier = this.folders.filter(
      (folder) => folder !== this.#state.folder && !this.#thinning.has(folder),
    );
    await Promise.all(
      earlier.map(async (folder) => {
        // Its disk may be away, or not let Loom write there.
        const thinning = this.#thinOutEarlier(folder, now).catch(() => {});
        this.#thinning.set(folder, thinning);
        await thinning;
        this.#thinning.delete(folder);
      }),
    );
  }

  async #thinOutEarlier(folder: string, now: number): Promise<void> {
    const copies = this.#state.copied[folder] ?? [];
    const keep = backupsToKeep(allOf([...copies, ...this.#backups.map(({ name }) => name)]), now);
    const keptNames = new Set([...keep].map(({ name }) => name));
    const old = copies.filter((name) => !keptNames.has(name));
    const today = dayAt(now);
    const isThinned = this.#thinnedOn.get(folder) === today;
    if (old.length === 0 && isThinned) return;
    // One that isn't there is only away, as in `thinOut`.
    const backups = await readBackups(folder);
    const gone = new Set(old.filter((name) => backups.some((backup) => backup.name === name)));
    if (this.#closed || (gone.size === 0 && isThinned)) return;
    if (gone.size > 0) {
      await removeBackupFiles(folder, old);
      // The folder stays noted until its Attachments are gone too.
      await this.#change(({ copied }) => ({
        copied: {
          ...copied,
          [folder]: (copied[folder] ?? []).filter((name) => !gone.has(name)),
        },
      }));
    }
    const left = backups.filter(({ name }) => !gone.has(name));
    const { named, all } = attachmentsNamed(folder, left);
    this.#thinnedOn.set(folder, today);
    // One that can't be read may name any of them.
    if (this.#closed || !all) return;
    // Without them, the disk itself may be away, and only where it is mounted be there.
    const isThere = gone.size > 0 || existsSync(join(folder, sharedAttachmentsDir));
    if (!(await thinOutAttachments(folder, named, now)) || !isThere) return;
    await this.#change(({ folder: picked, copied }) => {
      const { [folder]: noted = [], ...others } = copied;
      return { copied: noted.length > 0 || folder === picked ? copied : others };
    });
  }

  /** Where the backups' Attachments lie, the place beside the database first. */
  get attachmentCopies(): string[] {
    const { folder } = this.#state;
    return [this.dir, ...(folder ? [folder] : [])].map((place) =>
      join(place, sharedAttachmentsDir),
    );
  }

  /**
   * Sees to it that the backups in a place have their Attachments beside them, and
   * no others. Looks only when a backup was added since the last time that worked.
   * `working` is called before the first copy. Throws when the place can't be read
   * or can't take them.
   */
  async keepAttachments(place: string, now: number, working: () => void): Promise<void> {
    // Picked again just now, it may still lose some that the newest backup names.
    await this.#thinning.get(place);
    const backups = await readBackups(place);
    const newest = backups[0];
    // Without a backup it is no place of theirs, or its disk isn't there.
    if (!newest || this.#kept.get(place) === newest.name) return;
    const { named, all } = attachmentsNamed(place, backups);
    if (named.size > 0) working();
    const sources = [this.#attachments, ...this.attachmentCopies];
    await copyAttachmentsTo(place, named, sources, now, () => this.#closed);
    if (this.#closed) return;
    // One that can't be read may name any of them.
    if (all) await thinOutAttachments(place, named, now);
    this.#kept.set(place, newest.name);
  }

  /** Notes that every Attachment was read and compared today. */
  async noteChecked(now: number): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await this.#change({ checkedAt: now });
  }

  /** Notes that the picked folder has the newest backup; once a day is enough. */
  async copyIsGood(now: number): Promise<void> {
    if (dayAt(this.#state.goodAt) !== dayAt(now)) await this.#change({ goodAt: now });
  }

  #change(
    change: Partial<BackupState> | ((state: BackupState) => Partial<BackupState>),
  ): Promise<void> {
    const changed = this.#changing.then(async () => {
      if (this.#closed) return;
      const changes = typeof change === "function" ? change(this.#state) : change;
      const next = { ...this.#state, ...changes };
      await writeBackupState(this.dir, next);
      this.#state = next;
    });
    // One that fails is told to who asked, and the next goes on without it.
    this.#changing = changed.catch(() => {});
    return changed;
  }
}

/** The backups of these names, each once. */
const allOf = (names: readonly string[]): BackupFile[] =>
  [...new Set(names)].flatMap((name) => {
    const madeAt = madeAtOf(name);
    return madeAt === null ? [] : [{ name, madeAt }];
  });

/** Why the picked folder can't be used, as a sentence. */
export function noFolder(error: unknown): string {
  return isGone(error) ? t("server.failed.folderGoneDisk") : inWords(error);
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
