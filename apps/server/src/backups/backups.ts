// Loom's backups: once a day when something changed, before an update that
// changes the database, before going back to one, and when the person asks.
// Each goes beside the database and into the folder the person picked.
// Settings and the Inbox follow `live`. Decided in docs/adr/0008-pages-live-in-looms-database.md.

import { stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { BackupFile, BackupStatus, KeptBackup, SecondCopy } from "@loom/contract";
import { t } from "@loom/language";
import type { Clock } from "../clock.ts";
import { copyDatabase, needsMigration, type Database } from "../db/database.ts";
import { databaseFile, loomMigrations } from "../db/stores.ts";
import { LiveStream } from "../live-stream.ts";
import { leadsInto } from "../paths.ts";
import { dayAt } from "../today.ts";
import { BackupError, inWords, isDamage } from "./backup-error.ts";
import { madeAtOf, readBackupSizes } from "./backup-files.ts";
import { BackupStore, noFolder } from "./backup-store.ts";
import {
  carryLastSignIns,
  putInPlace,
  removeStaged,
  stageBackup,
  type Present,
  type StagedRestore,
} from "./restore.ts";
import { daysBetween } from "./retention.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** The database is older than this Loom, and couldn't be backed up before changing it. */
export class UpdateStoppedError extends SpokenError {
  override name = "UpdateStoppedError";
}

/** How often to look whether a backup or its copy is due. */
const lookEveryMs = 5 * 60_000;
/** From so many days on without a second copy, the Inbox says so. */
const lateAfterDays = 7;
/** A copy to a drive that hangs doesn't keep Loom from closing. */
const closingMs = 5_000;

/**
 * Backs the database in `dataDir` up when this Loom is about to migrate it.
 * Throws `UpdateStoppedError` when that fails; the database is as it was then.
 */
export async function backUpBeforeUpdate(dataDir: string, clock: Clock): Promise<void> {
  const path = join(dataDir, databaseFile);
  if (!needsMigration({ path, migrations: loomMigrations() })) return;
  try {
    const store = await BackupStore.open(dataDir);
    await store.add(clock.now(), (to) => copyDatabase(path, to));
  } catch (error) {
    throw new UpdateStoppedError(() => t("server.backups.cantUpdate", { why: inWords(error) }), {
      cause: error,
    });
  }
}

/** What a client may ask about backups, with a database that opens or without (recovery.ts). */
export interface BackupDesk {
  readonly live: LiveStream<BackupStatus, BackupStatus>;
  make(): Promise<BackupStatus>;
  pickFolder(folder: string): Promise<BackupStatus>;
  list(): Promise<{ backups: KeptBackup[]; problem: string | null }>;
  restore(wanted: { name: string; folder?: string | undefined }): Promise<BackupStatus>;
  dismissRestored(): Promise<BackupStatus>;
  startEmpty(): Promise<BackupStatus>;
}

/**
 * Ends all that uses the database, runs `step`, and starts Loom again, within
 * the same process. Returns at once. When `step` fails, Loom starts as it was
 * and says why.
 */
export type Restart = (step: () => Promise<void>) => void;

export interface BackupsOptions {
  db: Database;
  dataDir: string;
  clock: Clock;
  /**
   * Reads every Attachment again, once a day; those that are damaged come back from
   * a backup. Answers whether it got through all of them.
   */
  checkAttachments: () => Promise<boolean>;
  /** What a restore leaves as it is today. */
  present: Omit<Present, "signIns">;
  /** In a sentence, why Loom can't be stopped right now, or null. */
  cannotStop: () => (() => string) | null;
  restart: Restart;
  /** Why the restore Loom was just stopped for didn't happen. */
  restoreFailure: string | null;
}

export class Backups implements BackupDesk {
  readonly live: LiveStream<BackupStatus, BackupStatus>;
  readonly #db: Database;
  readonly #dataDir: string;
  readonly #clock: Clock;
  readonly #store: BackupStore;
  readonly #options: BackupsOptions;
  #doing: BackupStatus["doing"] = null;
  #failure: (() => string) | null = null;
  #copyProblem: (() => string) | null = null;
  /** Why the newest backup has no copy of some Attachment yet. */
  #attachmentsProblem: (() => string) | null = null;
  /** When every Attachment was last read, also when that couldn't be noted. */
  #checkedAt = 0;
  /** `Database.writes` when the last backup was made or found unnecessary. */
  #writesSeen = -1;
  /** What runs now, then what waits for it. */
  #queue: Promise<void> = Promise.resolve();
  #stopLooking: (() => void) | null = null;
  /** From the moment a restore is asked for, so that no second one is. */
  #restoring = false;

  private constructor(options: BackupsOptions, store: BackupStore) {
    this.#options = options;
    this.#db = options.db;
    this.#dataDir = options.dataDir;
    this.#clock = options.clock;
    this.#store = store;
    this.live = new LiveStream({ snapshot: () => this.status() });
  }

  static async open(options: BackupsOptions): Promise<Backups> {
    return new Backups(options, await BackupStore.open(options.dataDir));
  }

  /** Looks now whether something is due, and every few minutes from then on. */
  start(): void {
    const look = async () => {
      await this.#inTurn(() => this.#look());
      // Not in turn: an old drive that hangs costs no backup.
      await this.#store.thinOutEarlier(this.#clock.now());
    };
    this.#stopLooking = this.#clock.every(lookEveryMs, look);
    void look();
  }

  status(): BackupStatus {
    return forThePerson(this.#db, () => this.#inWords());
  }

  #inWords(): BackupStatus {
    const { folder } = this.#store.state;
    return {
      doing: this.#doing,
      madeAt: this.#store.backups[0]?.madeAt ?? null,
      failure: (this.#failure ?? this.#attachmentsProblem)?.() ?? null,
      secondCopy: folder ? this.#secondCopy(folder) : null,
      trouble: null,
      restoredAt: this.#store.state.restoredAt,
      restored: this.#store.state.restored,
      restoreFailure: this.#options.restoreFailure,
    };
  }

  /**
   * How the picked folder does. A backup that failed is no problem of a folder
   * that has the newest one, until it has gone without a new one for too long.
   */
  #secondCopy(folder: string): SecondCopy {
    const { copiedAt, goodAt } = this.#store.state;
    const problem = this.#copyProblem?.() ?? null;
    const failure = this.#failure?.();
    const why = problem ?? (failure ? t("server.backups.noNew", { why: failure }) : null);
    const days = daysBetween(goodAt, this.#clock.now());
    const lateDays = why && days >= lateAfterDays ? days : null;
    return { folder, copiedAt, problem: lateDays ? why : problem, lateDays };
  }

  /** The folder the person picked for the second copy. */
  get folder(): string | null {
    return this.#store.state.folder;
  }

  /** Where the backups' copies of the Attachments lie, the nearest first. */
  get attachmentCopies(): string[] {
    return this.#store.attachmentCopies;
  }

  /** Every folder outside Loom's own that holds copies Loom made. */
  get folders(): readonly string[] {
    return this.#store.folders;
  }

  /** Makes a backup and its second copy. The status says whether that worked. */
  async make(): Promise<BackupStatus> {
    await this.#inTurn(async () => {
      await this.#make();
      await this.#copy();
    });
    return this.status();
  }

  async pickFolder(input: string): Promise<BackupStatus> {
    const folder = await folderAt(input);
    if (await leadsInto(this.#dataDir, folder)) {
      throw new BackupError("invalid", () => t("refused.backups.folder"));
    }
    await this.#inTurn(async () => {
      await this.#store.pickFolder(folder, this.#clock.now());
      this.#copyProblem = null;
      if (this.#store.backups.length === 0) await this.#make();
      await this.#copy();
    });
    return this.status();
  }

  async list(): Promise<{ backups: KeptBackup[]; problem: string | null }> {
    const { backups, problem } = await this.#store.list();
    return { backups, problem: problem && forThePerson(this.#db, problem) };
  }

  /** Backs up the present, then goes back to a backup; Loom restarts for it. */
  async restore(wanted: { name: string; folder?: string | undefined }): Promise<BackupStatus> {
    if (this.#restoring) throw new BackupError("conflict", () => t("refused.backups.leaving"));
    this.#restoring = true;
    try {
      this.#requireStoppable();
      const paths = await pathsWanted(this.#store, wanted);
      let staged: StagedRestore | null = null;
      let damaged = false;
      await this.#inTurn(async () => {
        const present = { ...this.#options.present, signIns: this.#db };
        // First: the new backup may cost an old one, and that could be this one.
        staged = await stageBackup(this.#dataDir, paths, present, this.#clock.now());
        const error = await this.#make({ onlyIfChanged: true });
        damaged = isDamage(error);
        if (error && !damaged) {
          throw new BackupError("conflict", () =>
            t("refused.backups.presentFirst", { why: inWords(error) }),
          );
        }
      });
      this.#requireStoppable();
      this.#stopLooking?.();
      this.#now("restoring");
      this.#options.restart(() =>
        finishRestore(this.#dataDir, this.#clock, staged!, { name: wanted.name, keepOld: damaged }),
      );
    } catch (error) {
      this.#restoring = false;
      await removeStaged(this.#dataDir);
      throw error;
    }
    return this.status();
  }

  async dismissRestored(): Promise<BackupStatus> {
    await this.#store.forgetRestored();
    this.live.publish(this.status());
    return this.status();
  }

  startEmpty(): Promise<BackupStatus> {
    return Promise.reject(new BackupError("conflict", () => t("refused.backups.databaseFine")));
  }

  #requireStoppable(): void {
    const why = this.#options.cannotStop();
    if (why)
      throw new BackupError("conflict", () => t("refused.backups.restoreAfter", { busy: why() }));
  }

  /** Stops looking, and lets what runs come to its end. */
  async close(): Promise<void> {
    this.#stopLooking?.();
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise<void>((done) => (timer = setTimeout(done, closingMs)));
    await Promise.race([this.#queue, enough]);
    clearTimeout(timer);
    await this.#store.close();
  }

  async #look(): Promise<void> {
    const today = dayAt(this.#clock.now());
    // Before a backup, so that it gets what was put back.
    if (dayAt(Math.max(this.#checkedAt, this.#store.state.checkedAt)) !== today) {
      if (await this.#options.checkAttachments()) this.#checkedAt = this.#clock.now();
      // A folder that takes no note shows when the backup fails.
      await this.#store.noteChecked(this.#checkedAt).catch(() => {});
    }
    const madeToday = this.#store.backups.some(({ madeAt }) => dayAt(madeAt) === today);
    if (!madeToday && this.#db.writes !== this.#writesSeen) {
      await this.#make({ onlyIfChanged: true });
    }
    await this.#keepAttachments();
    await this.#copy();
  }

  /** Makes one, and returns why that failed, or null. */
  async #make(options: { onlyIfChanged?: boolean } = {}): Promise<unknown> {
    const writes = this.#db.writes;
    let failed: unknown = null;
    this.#now("making");
    try {
      await this.#store.add(this.#clock.now(), (path) => this.#db.copyTo(path), options);
      this.#writesSeen = writes;
      this.#failure = null;
    } catch (error) {
      console.error("[backups] A backup failed:", error);
      this.#failure = () => inWords(error);
      failed = error;
    }
    this.#now(null);
    await this.#keepAttachments();
    return failed;
  }

  /** Copies beside the backups what they need. The backup itself is there, whatever comes of it. */
  async #keepAttachments(): Promise<void> {
    if (this.#store.backups.length === 0) return;
    const before = this.#attachmentsProblem;
    try {
      const { dir } = this.#store;
      await this.#store.keepAttachments(dir, this.#clock.now(), () => this.#now("making"));
      this.#attachmentsProblem = null;
    } catch (error) {
      console.error("[backups] Not every Attachment could be copied:", error);
      this.#attachmentsProblem = () => t("server.backups.withoutFiles", { why: inWords(error) });
    }
    if (this.#doing || this.#attachmentsProblem !== before) this.#now(null);
  }

  /** Sees to it that the picked folder has the newest backup. */
  async #copy(): Promise<void> {
    if (!this.folder) return;
    const now = this.#clock.now();
    try {
      if (await this.#store.copyIsDue()) {
        this.#now("copying");
        await this.#store.copyNewest(now);
      }
      await this.#store.keepAttachments(this.folder, now, () => this.#now("copying"));
      // Without a new backup, the folder goes without one too.
      if (!this.#failure) await this.#store.copyIsGood(now);
      this.#copyProblem = null;
    } catch (error) {
      console.error(`[backups] No copy in ${this.folder}:`, error);
      this.#copyProblem = () => noFolder(error);
    }
    this.#now(null);
  }

  #now(doing: BackupStatus["doing"]): void {
    if (this.#doing === "restoring") return;
    this.#doing = doing;
    this.live.publish(this.status());
  }

  /** Runs `task` after what was asked for before it. */
  #inTurn(task: () => Promise<void>): Promise<void> {
    const run = this.#queue.then(task);
    this.#queue = run.catch((error: unknown) => console.error("[backups]", error));
    return run;
  }
}

/** The folder at a path the person gave. Refuses one that isn't there. */
/** A folder the person names, which has to be there. */
export async function folderAt(input: string): Promise<string> {
  if (!isAbsolute(input)) {
    throw new BackupError("invalid", () => t("refused.projects.notAPath", { given: input }));
  }
  const folder = resolve(input);
  const info = await stat(folder).catch(() => null);
  if (!info?.isDirectory())
    throw new BackupError("invalid", () => t("refused.projects.noFolder", { path: folder }));
  return folder;
}

/** The backups in any folder, newest first. */
export async function lookForBackups(
  input: string,
): Promise<{ folder: string; backups: BackupFile[] }> {
  const folder = await folderAt(input);
  try {
    return { folder, backups: await readBackupSizes(folder) };
  } catch (error) {
    throw new BackupError("invalid", () =>
      t("refused.backups.unreadableFolder", { path: folder, why: inWords(error) }),
    );
  }
}

/** Where the backup the person wants may lie; the first that opens is taken. */
export async function pathsWanted(
  store: BackupStore,
  { name, folder }: { name: string; folder?: string | undefined },
): Promise<string[]> {
  const { backups } = folder === undefined ? await store.list() : await lookForBackups(folder);
  // Only what a list named: a name is no path.
  if (!backups.some((backup) => backup.name === name)) return [];
  return folder === undefined ? store.pathsOf(name) : [join(resolve(folder), name)];
}

/**
 * The last of a restore, with nothing open: the present is backed up once more
 * if it changed while Loom was stopping, the database changes places, and what
 * came of it is noted.
 */
export async function finishRestore(
  dataDir: string,
  clock: Clock,
  staged: StagedRestore,
  { name, keepOld }: { name: string; keepOld: boolean },
): Promise<void> {
  const now = clock.now();
  const store = await BackupStore.open(dataDir);
  const damaged = keepOld || !(await keepLast(dataDir, store, now));
  const damagedFile = await putInPlace(dataDir, damaged ? new Date(now) : null);
  await store.noteRestored({ madeAt: madeAtOf(name) ?? now, ...staged, damagedFile }, now);
}

/** What was accepted after the present was copied is kept too. False when the database turns out damaged. */
async function keepLast(dataDir: string, store: BackupStore, now: number): Promise<boolean> {
  const path = join(dataDir, databaseFile);
  try {
    await store.add(now, (to) => copyDatabase(path, to), { onlyIfChanged: true });
    carryLastSignIns(dataDir);
  } catch (error) {
    if (isDamage(error)) return false;
    throw new SpokenError(() => t("server.backups.presentLost", { why: inWords(error) }), {
      cause: error,
    });
  }
  try {
    // Now, as the restored Loom may not know that something holds them, and remove them.
    await store.keepAttachments(store.dir, now, () => {});
  } catch (error) {
    // As with any backup, its Pages and chats are there without them.
    console.error("[backups] Not every Attachment of the present could be copied:", error);
  }
  return true;
}
