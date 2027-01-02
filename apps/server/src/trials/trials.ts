// Where an agent tries something out: a copy of loom.db with a Loom of its own over it,
// whose clock can be put forward. Everything works there as it does for the person, and
// nothing of it reaches them: no window follows the copy, no Device is told, and what is
// made there is gone with it (docs/adr/0012-agents-test-on-a-copy.md).

import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { workspaceStateFacts, type Day, type Page, type Workspace } from "@loom/contract";
import { addDays } from "@loom/databases";
import { AttachmentTexts } from "../attachments/attachment-texts.ts";
import { Attachments } from "../attachments/attachments.ts";
import { SettableClock, type Clock } from "../clock.ts";
import type { Pictures } from "../blocks/pictures.ts";
import { DailyNotes } from "../daily-notes/daily-notes.ts";
import { Databases } from "../databases/databases.ts";
import { Imports } from "../databases/imports.ts";
import { openDatabase, type Database } from "../db/database.ts";
import { databaseFile, loomMigrations } from "../db/stores.ts";
import { Pages } from "../pages/pages.ts";
import { Projects } from "../projects/projects.ts";
import { Reminders } from "../reminders/reminders.ts";
import { Repeats } from "../repeats/repeats.ts";
import type { RouterDeps } from "../router.ts";
import { pagesHolding } from "../search/search-index.ts";
import { Search } from "../search/search.ts";
import { Today } from "../today.ts";
import type { KnownPages } from "../tools/known-pages.ts";
import type { LoomToolsOptions } from "../tools/loom-tools.ts";
import { Trash } from "../trash/trash.ts";

/** In the data folder. Whatever is in it as Loom starts was left by one that was cut off. */
export const trialsDir = "trials";

export interface TrialsOptions {
  db: Database;
  dataDir: string;
  /** Where the Attachments lie. The copy reads them there and adds none. */
  attachmentsDir: string;
  clock: Clock;
  workspaces: () => readonly Workspace[];
  workspace: (id: string) => Workspace | undefined;
  sessions: ConstructorParameters<typeof Search>[0]["sessions"];
  /** Takes pictures of the Pages there; undefined where nobody can. */
  picturesOf?: (its: OfTheCopy) => Pictures | undefined;
  /** So long a copy is kept that an agent may go on with. */
  keptMs?: number;
}

/** What a window that shows the copy reads in the place of the person's. */
export type OfTheCopy = Pick<
  RouterDeps,
  | "projects"
  | "pages"
  | "databases"
  | "imports"
  | "repeats"
  | "reminders"
  | "dailyNotes"
  | "search"
  | "trash"
  | "today"
  | "attachments"
>;

/** What Loom said on a day that was gone to. */
export interface Said {
  day: Day;
  title: string;
}

/** One copy. */
export interface Trial {
  /** What Loom's tools work with there, in place of the person's. */
  has: Pick<
    LoomToolsOptions,
    | "pages"
    | "databases"
    | "imports"
    | "search"
    | "trash"
    | "texts"
    | "attachments"
    | "holding"
    | "projects"
    | "today"
    | "pictures"
  > & { coming: Reminders["coming"] };
  /** What the agent knows of the Pages there, from the first time it is asked. */
  known?: KnownPages;
  /** When each Page was last changed as it was copied. */
  asOf?: Map<string, number>;
  /** The Pages that the agent made there, the first one first. */
  made: string[];
  /** What it did there, for what of it the person is to have (take-over.ts). */
  steps: TrialStep[];
  /** What the person has by now of the Pages made there, by the ids these have there. */
  taken: Map<string, string>;
  /** Has Loom do at once what it does by itself after a change. */
  settle(): void;
  /** Lets the days go by until this one is there, each with what comes on it. */
  goTo(day: Day): Promise<{ came: Page[]; said: Said[] }>;
}

/** One step that was done on a copy. */
export interface TrialStep {
  tool: string;
  /** With every Page by its address on the copy. */
  input: unknown;
  /** The Pages it made there. */
  made: readonly string[];
  /** Whether it was done for the person too. */
  isTaken: boolean;
}

export class Trials {
  readonly #options: TrialsOptions;
  readonly #kept = new Map<string, Kept>();
  /** One at a time for each Session: a call may go on with the copy of the one before. */
  readonly #turns = new Map<string, Promise<unknown>>();
  #isClosed = false;

  constructor(options: TrialsOptions) {
    this.#options = options;
  }

  /** Clears away what a Loom that was cut off left behind. */
  async tidy(): Promise<void> {
    await rm(join(this.#options.dataDir, trialsDir), { recursive: true, force: true });
  }

  /**
   * Does `work` on a copy of what there is now, or on the one that this Session's last
   * call had, if it is still there.
   */
  use<T>(
    sessionId: string,
    { goOn }: { goOn: boolean },
    work: (trial: Trial) => Promise<T>,
  ): Promise<T> {
    const before = this.#turns.get(sessionId) ?? Promise.resolve();
    const turn = before
      .catch(() => {})
      .then(async () => {
        const kept = this.#kept.get(sessionId);
        if (goOn && !kept) throw new NoTrialError();
        clearTimeout(kept?.timer);
        if (!goOn) await this.#end(sessionId);
        const trial = goOn && kept ? kept.trial : await this.#open(sessionId);
        try {
          return await work(trial);
        } finally {
          const timer = setTimeout(
            () => void this.#end(sessionId),
            this.#options.keptMs ?? 10 * 60_000,
          );
          timer.unref();
          const now = this.#kept.get(sessionId);
          if (now) now.timer = timer;
          if (this.#isClosed) await this.#end(sessionId);
        }
      });
    this.#turns.set(sessionId, turn);
    void turn
      .catch(() => {})
      .then(() => {
        if (this.#turns.get(sessionId) === turn) this.#turns.delete(sessionId);
      });
    return turn;
  }

  async close(): Promise<void> {
    this.#isClosed = true;
    await Promise.all([...this.#kept.keys()].map((id) => this.#end(id)));
  }

  async #end(sessionId: string): Promise<void> {
    const kept = this.#kept.get(sessionId);
    if (!kept) return;
    this.#kept.delete(sessionId);
    clearTimeout(kept.timer);
    await kept.end();
  }

  async #open(sessionId: string): Promise<Trial> {
    const folder = join(this.#options.dataDir, trialsDir, randomUUID());
    await mkdir(join(folder, "attachments"), { recursive: true });
    const clear = () => rm(folder, { recursive: true, force: true, maxRetries: 5 });
    try {
      const path = join(folder, databaseFile);
      await this.#options.db.copyTo(path);
      const db = openDatabase({ path, migrations: loomMigrations() });
      const { trial, stop } = over(db, folder, this.#options);
      this.#kept.set(sessionId, {
        trial,
        timer: undefined,
        end: async () => {
          stop();
          db.close();
          await clear();
        },
      });
      return trial;
    } catch (error) {
      await clear();
      throw error;
    }
  }
}

/** There is no copy to go on with. */
export class NoTrialError extends Error {}

interface Kept {
  trial: Trial;
  timer: NodeJS.Timeout | undefined;
  end: () => Promise<void>;
}

/** A Loom over a copy, as far as its Pages go. */
function over(
  db: Database,
  folder: string,
  { clock: theirs, workspace, workspaces, sessions, attachmentsDir, picturesOf }: TrialsOptions,
): { trial: Trial; stop: () => void } {
  const clock = new SettableClock(theirs.now());
  const now = () => clock.now();
  const today = new Today(clock);
  const projects = new Projects(db);
  const pages = new Pages({ db, hasProject: (id) => !!projects.get(id), workspace, now });
  const databases = new Databases({ db, pages, today: () => today.day });
  const nothing = { stopIn: async () => {}, forgetProject: () => () => {} };
  const trash = new Trash({ db, projects, pages, workspaces: nothing, layouts: nothing, now });
  const imports = new Imports({ db, pages, databases, trash, today: () => today.day, now });
  const isClosed = (id: string) => {
    const its = workspace(id);
    return !its || workspaceStateFacts[its.state].ended;
  };
  const repeats = new Repeats({ db, pages, trash, today, isClosed });
  let said: Said[] = [];
  const reminders = new Reminders({
    db,
    pages,
    trash,
    clock,
    isClosed,
    notifier: { remind: (_, { title }) => void said.push({ day: today.day, title }) },
  });
  reminders.start();
  const search = new Search({
    db,
    projects: () => projects.list(),
    workspaces,
    sessions,
    pages: () => pages.list(),
    trash: () => trash.list(),
  });
  const attachments = new Attachments({
    db,
    dir: join(folder, "attachments"),
    now,
    holders: [],
    backups: () => [attachmentsDir],
    startsEmpty: true,
  });
  const texts = new AttachmentTexts({ db, attachments });
  const pictures = picturesOf?.({
    projects,
    pages,
    databases,
    imports,
    repeats,
    reminders,
    dailyNotes: new DailyNotes({ db, pages, trash, today }),
    search,
    trash,
    today,
    attachments,
  });
  return {
    trial: {
      has: {
        pages,
        databases,
        imports,
        search,
        trash,
        texts,
        attachments,
        holding: (id) => pagesHolding(db, id),
        projects: () => projects.list(),
        today: () => today.day,
        pictures,
        coming: (...of) => reminders.coming(...of),
      },
      made: [],
      steps: [],
      taken: new Map(),
      settle: () => repeats.look(),
      goTo: async (day) => {
        const there = new Set(pages.list().map(({ id }) => id));
        said = [];
        for (let next = addDays(today.day, 1); next <= day; next = addDays(next, 1)) {
          // Its last minute, so that all of its reminders have come.
          await clock.set(new Date(`${next}T23:59:00`).getTime());
        }
        return { came: pages.list().filter(({ id }) => !there.has(id)), said };
      },
    },
    stop: () => {
      repeats.stop();
      reminders.stop();
      today.close();
      search.stop();
      texts.stop();
    },
  };
}
