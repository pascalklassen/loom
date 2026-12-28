// Loom's backups: once a day when something changed, before an update that
// changes the database, and when the person asks. Each goes beside the
// database and into the folder the person picked. Settings and the Inbox
// follow `live`. Decided in docs/adr/0008-pages-live-in-looms-database.md.

import { stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import type { BackupStatus } from "@loom/contract";
import type { Clock } from "../clock.ts";
import { copyDatabase, needsMigration, type Database } from "../db/database.ts";
import { databaseFile, loomMigrations } from "../db/stores.ts";
import { LiveStream } from "../live-stream.ts";
import { isInsideOrSame } from "../paths.ts";
import { BackupStore } from "./backup-store.ts";
import { dayOf, daysBetween } from "./retention.ts";

/** A request the server refuses, with a message fit to show the person. */
export class BackupError extends Error {
  override name = "BackupError";
  readonly reason = "invalid";
}

/** The database is older than this Loom, and couldn't be backed up before changing it. */
export class UpdateStoppedError extends Error {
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
    throw new UpdateStoppedError(
      `This version of Loom has to change its database, and couldn't back it up first. ${inWords(error)} ` +
        "Nothing was changed. Loom tries again when you start it.",
      { cause: error },
    );
  }
}

export class Backups {
  readonly live: LiveStream<BackupStatus, BackupStatus>;
  readonly #db: Database;
  readonly #dataDir: string;
  readonly #clock: Clock;
  readonly #store: BackupStore;
  #doing: BackupStatus["doing"] = null;
  #failure: string | null = null;
  #copyProblem: string | null = null;
  /** `Database.writes` when the last backup was made or found unnecessary. */
  #writesSeen = -1;
  /** What runs now, then what waits for it. */
  #queue: Promise<void> = Promise.resolve();
  #stopLooking: (() => void) | null = null;

  private constructor(db: Database, dataDir: string, clock: Clock, store: BackupStore) {
    this.#db = db;
    this.#dataDir = dataDir;
    this.#clock = clock;
    this.#store = store;
    this.live = new LiveStream({ snapshot: () => this.status() });
  }

  static async open(db: Database, dataDir: string, clock: Clock): Promise<Backups> {
    return new Backups(db, dataDir, clock, await BackupStore.open(dataDir));
  }

  /** Looks now whether something is due, and every few minutes from then on. */
  start(): void {
    const look = () => this.#inTurn(() => this.#look());
    this.#stopLooking = this.#clock.every(lookEveryMs, look);
    void look();
  }

  status(): BackupStatus {
    const { folder, copiedAt } = this.#store.state;
    return {
      doing: this.#doing,
      madeAt: this.#store.backups[0]?.madeAt ?? null,
      failure: this.#failure,
      secondCopy: folder
        ? { folder, copiedAt, problem: this.#copyProblem, lateDays: this.#lateDays() }
        : null,
    };
  }

  /** The folder the person picked for the second copy. */
  get folder(): string | null {
    return this.#store.state.folder;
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
    if (!isAbsolute(input)) {
      throw new BackupError(`Give the full path to the folder, not ${input}`);
    }
    const folder = resolve(input);
    const info = await stat(folder).catch(() => null);
    if (!info?.isDirectory()) throw new BackupError(`There's no folder at ${folder}`);
    if (isInsideOrSame(this.#dataDir, folder)) {
      throw new BackupError("That is Loom's own folder. Pick one on another disk.");
    }
    await this.#inTurn(async () => {
      await this.#store.pickFolder(folder, this.#clock.now());
      this.#copyProblem = null;
      if (this.#store.backups.length === 0) await this.#make();
      await this.#copy();
    });
    return this.status();
  }

  /** Stops looking, and lets what runs come to its end. */
  async close(): Promise<void> {
    this.#stopLooking?.();
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise<void>((done) => (timer = setTimeout(done, closingMs)));
    await Promise.race([this.#queue, enough]);
    clearTimeout(timer);
  }

  async #look(): Promise<void> {
    const today = dayOf(this.#clock.now());
    const madeToday = this.#store.backups.some(({ madeAt }) => dayOf(madeAt) === today);
    if (!madeToday && this.#db.writes !== this.#writesSeen) {
      await this.#make({ onlyIfChanged: true });
    }
    await this.#copy();
  }

  async #make(options: { onlyIfChanged?: boolean } = {}): Promise<void> {
    const writes = this.#db.writes;
    this.#now("making");
    try {
      await this.#store.add(this.#clock.now(), (path) => this.#db.copyTo(path), options);
      this.#writesSeen = writes;
      this.#failure = null;
    } catch (error) {
      console.error("[backups] A backup failed:", error);
      this.#failure = inWords(error);
    }
    this.#now(null);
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
      // Without a new backup, the folder goes without one too.
      if (!this.#failure) await this.#store.copyIsGood(now);
      this.#copyProblem = this.#failure && `Loom couldn't make a new backup. ${this.#failure}`;
    } catch (error) {
      console.error(`[backups] No copy in ${this.folder}:`, error);
      const why = inWords(error);
      this.#copyProblem = why === folderGone ? `${why} Is its disk connected?` : why;
    }
    this.#now(null);
  }

  #lateDays(): number | null {
    if (!this.#copyProblem) return null;
    const days = daysBetween(this.#store.state.goodAt, this.#clock.now());
    return days >= lateAfterDays ? days : null;
  }

  #now(doing: BackupStatus["doing"]): void {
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

const folderGone = "The folder isn't there.";

/** Why something failed, as a sentence for the person. */
function inWords(error: unknown): string {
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
