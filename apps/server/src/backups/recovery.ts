// The backups while Loom has no database to work with (database-trouble.ts):
// all it can do is go back to one, or start empty when none opens.

import type { BackupStatus, DatabaseTrouble, KeptBackup } from "@loom/contract";
import { t } from "@loom/language";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/database.ts";
import { LiveStream } from "../live-stream.ts";
import { inKeptLanguage } from "../settings/kept-language.ts";
import { SettingsStore } from "../settings/settings.ts";
import { BackupError } from "./backup-error.ts";
import { BackupStore } from "./backup-store.ts";
import { finishRestore, pathsWanted, type BackupDesk, type Restart } from "./backups.ts";
import { putInPlace, removeStaged, stageBackup, stageEmpty } from "./restore.ts";
import { worktreesUnder } from "./restored-work.ts";

export interface RecoveryOptions {
  dataDir: string;
  clock: Clock;
  trouble: DatabaseTrouble;
  /** Holds the Devices that signed in since Loom started without its database. */
  signIns: Database;
  /** Where Worktrees lie unless the database names another root. */
  worktreeRoot: string;
  restart: Restart;
  /** Why the restore Loom was just stopped for didn't happen. */
  restoreFailure: string | null;
}

export class Recovery implements BackupDesk {
  readonly live: LiveStream<BackupStatus, BackupStatus>;
  readonly #options: RecoveryOptions;
  readonly #store: BackupStore;
  #leaving = false;

  private constructor(options: RecoveryOptions, store: BackupStore) {
    this.#options = options;
    this.#store = store;
    this.live = new LiveStream({ snapshot: () => this.status() });
  }

  static async open(options: RecoveryOptions): Promise<Recovery> {
    return new Recovery(options, await BackupStore.open(options.dataDir));
  }

  status(): BackupStatus {
    const { folder, copiedAt, restoredAt } = this.#store.state;
    return {
      doing: this.#leaving ? "restoring" : null,
      madeAt: this.#store.backups[0]?.madeAt ?? null,
      failure: null,
      secondCopy: folder ? { folder, copiedAt, problem: null, lateDays: null } : null,
      trouble: this.#options.trouble,
      restoredAt,
      restored: null,
      restoreFailure: this.#options.restoreFailure,
    };
  }

  async list(): Promise<{ backups: KeptBackup[]; problem: string | null }> {
    const { backups, problem } = await this.#store.list();
    return { backups, problem: problem && inKeptLanguage(this.#options.dataDir, problem) };
  }

  restore(wanted: { name: string; folder?: string | undefined }): Promise<BackupStatus> {
    const { dataDir, clock, signIns, worktreeRoot } = this.#options;
    return this.#leave(async () => {
      const paths = await pathsWanted(this.#store, wanted);
      const present = {
        signIns,
        // No database says which there are, so what lies in the roots does.
        worktrees: (restored: Database) => {
          const root = new SettingsStore(restored).read().worktreeRoot;
          return worktreesUnder(root ? [root, worktreeRoot] : [worktreeRoot]);
        },
      };
      const staged = await stageBackup(dataDir, paths, present, clock.now());
      return () => finishRestore(dataDir, clock, staged, { name: wanted.name, keepOld: true });
    });
  }

  startEmpty(): Promise<BackupStatus> {
    const { dataDir, clock, signIns, trouble } = this.#options;
    return this.#leave(async () => {
      if (trouble.offer) throw new BackupError("conflict", () => t("refused.backups.opens"));
      await stageEmpty(dataDir, signIns);
      return async () => void (await putInPlace(dataDir, new Date(clock.now())));
    });
  }

  make(): Promise<BackupStatus> {
    return Promise.reject(noDatabase());
  }

  pickFolder(): Promise<BackupStatus> {
    return Promise.reject(noDatabase());
  }

  async dismissRestored(): Promise<BackupStatus> {
    return this.status();
  }

  /** Lets `prepare` make the new database ready, then restarts into it. */
  async #leave(prepare: () => Promise<() => Promise<void>>): Promise<BackupStatus> {
    if (this.#leaving) throw new BackupError("conflict", () => t("refused.backups.leaving"));
    this.#leaving = true;
    try {
      const step = await prepare();
      this.live.publish(this.status());
      this.#options.restart(step);
    } catch (error) {
      this.#leaving = false;
      await removeStaged(this.#options.dataDir);
      throw error;
    }
    return this.status();
  }
}

function noDatabase(): BackupError {
  return new BackupError("conflict", () => t("refused.backups.noDatabase"));
}
