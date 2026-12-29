// Where the files are today that Pages and messages link to: one that was moved is
// followed, one that was deleted says by which commit, and one that only an open
// Workspace has is found there (https://github.com/pascalklassen/loom/issues/48).
//
// A file at its path takes no git. What git has to be asked for is kept for the commit
// the checkout is at, and for the next ones as long as they leave the file alone. What
// isn't committed can change without a sign of it, so that is asked each time, once for
// all links that ask together. A repository is searched for so many files at a time, each
// for so long, and holds up no other. Nothing that opens a Page waits for it.

import {
  linkedFile,
  type CheckoutRef,
  type FileNow,
  type FileNowInput,
  type LinkedLines,
} from "@loom/contract";
import { wordsOfLines } from "@loom/pages";
import {
  followed,
  goneUncommitted,
  headOf,
  isIn,
  touchedSince,
  type Fate,
  type MovesByCommit,
} from "../git/moved-files.ts";
import type { Workspaces } from "../workspaces/workspaces.ts";
import type { CheckoutFiles } from "./checkout-files.ts";
import { linesAgain, wordsAt } from "./lines-again.ts";

/** Git looks for so many files of a repository at a time. */
const searchesAtOnce = 2;
/** And so long for one. */
const longestSearchMs = 20_000;
/** So many answers are kept. */
const keptAtMost = 5_000;
/** And what so many ranges of commits touched. */
const rangesKeptAtMost = 20;

export interface LinkedFilesOptions {
  files: Pick<CheckoutFiles, "has" | "read" | "root">;
  workspaces: Pick<Workspaces, "list" | "get">;
}

type Deleted = Extract<FileNow, { state: "deleted" }>;
/** Where a file is, or that it is deleted. */
type Found = { checkout: CheckoutRef; path: string } | Deleted;

type Limits = { signal: AbortSignal };

/** The searches of one repository. */
interface Queue {
  running: number;
  waiting: { go: () => void; giveUp: (why: Error) => void }[];
}

/** Another search took too long, so this one wasn't begun. */
class GivenUp extends Error {}

export class LinkedFiles {
  readonly #files: LinkedFilesOptions["files"];
  readonly #workspaces: LinkedFilesOptions["workspaces"];
  /** By the commit and the path. */
  readonly #kept = new Map<string, Promise<Fate | null>>();
  /** The last answer for a path in a checkout, and the commit that was at. */
  readonly #last = new Map<string, { head: string; fate: Fate | null }>();
  /** What the commits between two touched, by those two; null when that isn't known. */
  readonly #touched = new Map<string, Promise<ReadonlySet<string> | null>>();
  readonly #moves: MovesByCommit = new Map();
  /** Whether one commit is in the history of another, by the two. */
  readonly #past = new Map<string, boolean>();
  /** What git is asked right now, by its question: twenty links ask for one HEAD. */
  readonly #asked = new Map<string, Promise<unknown>>();
  readonly #stopping = new AbortController();
  /** By the repository's folder. */
  readonly #queues = new Map<string, Queue>();

  constructor(options: LinkedFilesOptions) {
    this.#files = options.files;
    this.#workspaces = options.workspaces;
  }

  async now({ checkout, path, lines, words }: FileNowInput): Promise<FileNow> {
    try {
      const found = await this.#find(checkout, path);
      if (!found) return { state: "not-here" };
      if ("state" in found) return found;
      const { lines: today, ...rest } = await this.#linesIn(found, lines, words);
      // Git may know paths that no link can have.
      const at = linkedFile.parse(found.path);
      return { state: "there", checkout: found.checkout, path: at, lines: today, ...rest };
    } catch (error) {
      if (!this.#stopping.signal.aborted) {
        console.error(`[files] looking for ${JSON.stringify(path)}:`, error);
      }
      return { state: "unknown" };
    }
  }

  /** Ends what git is still asked. */
  stop(): void {
    this.#stopping.abort();
  }

  async #find(asked: CheckoutRef, path: string): Promise<Found | null> {
    const own = "workspaceId" in asked ? asked.workspaceId : null;
    const project = this.#projectOf(asked);
    let deleted: Deleted | null = null;
    for (const checkout of own === null ? [asked] : [asked, project]) {
      const found = await this.#follow(checkout, path);
      if (!found) continue;
      if ("state" in found) deleted ??= found;
      else if (!deleted || (await this.#isPast(deleted, checkout))) return found;
    }
    // It may be too new for the Project's code, for the first time or once more.
    const open = this.#workspaces
      .list()
      .filter(({ id, projectId }) => projectId === project.projectId && id !== own)
      .flatMap(({ id }) => (this.#canRead({ workspaceId: id }) ? [{ workspaceId: id }] : []));
    for (const checkout of open) {
      for (const at of new Set([path, deleted?.path ?? path])) {
        if (!(await this.#files.has(checkout, at))) continue;
        if (!deleted || (await this.#isPast(deleted, checkout))) return { checkout, path: at };
      }
    }
    if (deleted || open.length === 0) return deleted;
    const known = await this.#headOf(project);
    for (const checkout of open) {
      const found = await this.#follow(checkout, path, known);
      if (found && !("state" in found)) return found;
    }
    return null;
  }

  /**
   * Whether a checkout has a file's deletion behind it. If the file is there all the
   * same it was made again; without it, it is the old file that is still there.
   */
  async #isPast({ by }: Deleted, checkout: CheckoutRef): Promise<boolean> {
    const head = by && (await this.#headOf(checkout));
    if (!by || !head) return false;
    const question = `${by.hash} in ${head}`;
    let isPast = this.#past.get(question);
    if (isPast === undefined) {
      const repository = this.#repositoryOf(checkout);
      isPast = await this.#ask(question, repository, (limits) =>
        isIn(repository, by.hash, head, limits),
      );
      if (this.#past.size >= keptAtMost) this.#past.clear();
      this.#past.set(question, isPast);
    }
    return isPast;
  }

  #projectOf(checkout: CheckoutRef): { projectId: string } {
    if ("projectId" in checkout) return checkout;
    const { projectId } = this.#workspaces.get(checkout.workspaceId)!;
    return { projectId };
  }

  #canRead(checkout: CheckoutRef): boolean {
    try {
      this.#files.root(checkout);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The folder git searches for a checkout, the Project's: it has the same commits, and a
   * git at work in a Worktree would keep Windows from removing that.
   */
  #repositoryOf(checkout: CheckoutRef): string {
    return this.#files.root(this.#projectOf(checkout));
  }

  /** The file in one checkout. What the commit `known` can reach was looked through already. */
  async #follow(
    checkout: CheckoutRef,
    path: string,
    known: string | null = null,
  ): Promise<Found | null> {
    if (await this.#files.has(checkout, path)) return { checkout, path };
    const head = await this.#headOf(checkout);
    if (head === null) return null;
    const fate = await this.#committed(checkout, head, path, known);
    if (!fate) return null;
    // Also one that was deleted and is made again, but not committed.
    if (await this.#files.has(checkout, fate.path)) return { checkout, path: fate.path };
    if (fate.deletedBy) return { state: "deleted", path: fate.path, by: fate.deletedBy };
    const root = this.#files.root(checkout);
    const gone = await this.#ask(`gone ${root} ${head}`, this.#repositoryOf(checkout), (limits) =>
      goneUncommitted(root, head, limits),
    );
    const to = gone.get(fate.path);
    if (to === null) return { state: "deleted", path: fate.path, by: null };
    // Not among them it isn't gone: a sparse checkout, say, leaves it out.
    return { checkout, path: to ?? fate.path };
  }

  /** What the commits up to `head` say, found out once for each and path. */
  async #committed(
    checkout: CheckoutRef,
    head: string,
    path: string,
    known: string | null,
  ): Promise<Fate | null> {
    const here = `${this.#files.root(checkout)}\0${path}`;
    const last = known === null ? this.#last.get(here) : { head: known, fate: null };
    const key = [head, known ?? "", path].join("\0");
    let found = this.#kept.get(key);
    if (!found) {
      found = this.#search(this.#repositoryOf(checkout), path, head, known, last);
      if (this.#kept.size >= keptAtMost) this.#kept.clear();
      this.#kept.set(key, found);
    }
    try {
      const fate = await found;
      if (known === null) {
        if (this.#last.size >= keptAtMost) this.#last.clear();
        this.#last.set(here, { head, fate });
      }
      return fate;
    } catch (error) {
      // One that took too long itself isn't tried again until the next commit: each
      // opening of its Page would wait as long.
      if (error instanceof GivenUp) this.#kept.delete(key);
      throw error;
    }
  }

  /** What git says of the path in `head`, from the `last` answer as far as that goes. */
  async #search(
    repository: string,
    path: string,
    head: string,
    known: string | null,
    last: { head: string; fate: Fate | null } | undefined,
  ): Promise<Fate | null> {
    if (last) {
      const { fate } = last;
      const touched = await this.#touchedSince(repository, last.head, head, known === null);
      if (touched && !touched.has(path) && !(fate && touched.has(fate.path))) return fate;
    }
    const before = known === null ? [] : [known];
    return this.#limited(repository, (limits) =>
      followed(repository, path, head, before, this.#moves, limits),
    );
  }

  /**
   * What the commits after `from` up to `head` touched. Null when git can't tell, or when
   * `from` has to be in the history of `head` and isn't, as after a rebase: each path is
   * searched by itself then.
   */
  async #touchedSince(
    repository: string,
    from: string,
    head: string,
    hasToBeIn: boolean,
  ): Promise<ReadonlySet<string> | null> {
    const key = [repository, from, head].join("\0");
    let touched = this.#touched.get(key);
    if (!touched) {
      touched = this.#limited(repository, async (limits) =>
        hasToBeIn && !(await isIn(repository, from, head, limits))
          ? null
          : touchedSince(repository, from, head, limits),
      );
      if (this.#touched.size >= rangesKeptAtMost) this.#touched.clear();
      this.#touched.set(key, touched);
    }
    try {
      return await touched;
    } catch (error) {
      if (!(error instanceof GivenUp)) return null;
      this.#touched.delete(key);
      throw error;
    }
  }

  async #linesIn(
    { checkout, path }: { checkout: CheckoutRef; path: string },
    lines: LinkedLines | null,
    words: string | null,
  ): Promise<Pick<Extract<FileNow, { state: "there" }>, "lines" | "rewritten" | "words">> {
    const content = lines && (await this.#files.read(checkout, path)).content;
    if (!lines || content === null) return { lines, rewritten: false, words: null };
    const again = linesAgain(content, lines, words);
    const said =
      words === null && !again.rewritten ? wordsOfLines(wordsAt(content, again.lines)) : null;
    return { ...again, words: said };
  }

  #headOf(checkout: CheckoutRef): Promise<string | null> {
    const root = this.#files.root(checkout);
    return this.#ask(`head ${root}`, this.#repositoryOf(checkout), (limits) =>
      headOf(root, limits),
    );
  }

  /** What git says now; whoever asks the same meanwhile gets the same answer. */
  #ask<T>(question: string, repository: string, ask: (limits: Limits) => Promise<T>): Promise<T> {
    const running = this.#asked.get(question);
    if (running) return running as Promise<T>;
    const answer = this.#limited(repository, ask).finally(() => this.#asked.delete(question));
    this.#asked.set(question, answer);
    return answer;
  }

  /**
   * Runs `work` when it is its turn in the repository. Once one took too long, those that
   * wait are given up: they would most likely take as long, one after the other.
   */
  async #limited<T>(repository: string, work: (limits: Limits) => Promise<T>): Promise<T> {
    const queue = this.#queues.get(repository) ?? { running: 0, waiting: [] };
    this.#queues.set(repository, queue);
    if (queue.running >= searchesAtOnce) {
      await new Promise<void>((go, giveUp) => queue.waiting.push({ go, giveUp }));
    } else queue.running += 1;
    const longEnough = AbortSignal.timeout(longestSearchMs);
    const signal = AbortSignal.any([this.#stopping.signal, longEnough]);
    try {
      return await work({ signal });
    } finally {
      if (signal.aborted) {
        const why = new GivenUp("Another search in this repository took too long");
        for (const { giveUp } of queue.waiting.splice(0)) giveUp(why);
      }
      const next = queue.waiting.shift();
      if (next) next.go();
      else queue.running -= 1;
      if (queue.running === 0) this.#queues.delete(repository);
    }
  }
}
