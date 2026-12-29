// Where the files are today that Pages and messages link to: one that was moved is
// followed, one that was deleted says by which commit, and one that only an open
// Workspace has is found there (https://github.com/pascalklassen/loom/issues/48).
//
// A file at its path takes no git. What git has to be asked for is kept for the commit
// the checkout is at, and what isn't committed until `git status` gives something else,
// so it is asked once; and only for so many files at a time, each for so long. Nothing
// that opens a Page waits for it.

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
  followedUncommitted,
  headOf,
  uncommitted,
  type Fate,
} from "../git/moved-files.ts";
import type { Workspaces } from "../workspaces/workspaces.ts";
import type { CheckoutFiles } from "./checkout-files.ts";
import { linesAgain, wordsAt } from "./lines-again.ts";

/** Git looks for so many files at a time. */
const searchesAtOnce = 2;
/** And so long for one. */
const longestSearchMs = 20_000;
/** So many answers are kept. */
const keptAtMost = 5_000;

export interface LinkedFilesOptions {
  files: Pick<CheckoutFiles, "has" | "read" | "root">;
  workspaces: Pick<Workspaces, "list" | "get">;
}

/** Where a file is, or that it is deleted. Null when it was never there. */
type Found = { checkout: CheckoutRef; path: string } | Extract<FileNow, { state: "deleted" }>;

export class LinkedFiles {
  readonly #files: LinkedFilesOptions["files"];
  readonly #workspaces: LinkedFilesOptions["workspaces"];
  /** By the commit, or by what isn't committed, and the path. */
  readonly #kept = new Map<string, Promise<Fate | null>>();
  /** What git is asked right now, by its question: twenty links ask for one HEAD. */
  readonly #asked = new Map<string, Promise<unknown>>();
  readonly #stopping = new AbortController();
  readonly #waiting: (() => void)[] = [];
  #searching = 0;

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
    const inAsked = await this.#follow(asked, path);
    if (inAsked) return inAsked;
    const own = "workspaceId" in asked ? asked.workspaceId : null;
    const project = this.#projectOf(asked);
    if (own !== null) {
      const inProject = await this.#follow(project, path);
      if (inProject) return inProject;
    }
    // It may be too new for the Project's code.
    const open = this.#workspaces
      .list()
      .filter(({ id, projectId }) => projectId === project.projectId && id !== own)
      .flatMap(({ id }) => (this.#canRead({ workspaceId: id }) ? [{ workspaceId: id }] : []));
    for (const checkout of open) {
      if (await this.#files.has(checkout, path)) return { checkout, path };
    }
    if (open.length === 0) return null;
    const known = await this.#headOf(this.#files.root(project));
    for (const checkout of open) {
      const found = await this.#follow(checkout, path, known === null ? [] : [known]);
      if (found && !("state" in found)) return found;
    }
    return null;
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

  /** The file in one checkout. What the commits `before` can reach was looked through already. */
  async #follow(
    checkout: CheckoutRef,
    path: string,
    before: readonly string[] = [],
  ): Promise<Found | null> {
    if (await this.#files.has(checkout, path)) return { checkout, path };
    const root = this.#files.root(checkout);
    const head = await this.#headOf(root);
    if (head === null) return null;
    // A git at work in a Worktree would keep Windows from removing it: the Project's
    // folder has the same commits.
    const repository = this.#files.root(this.#projectOf(checkout));
    const committed = await this.#keep([head, ...before, path], (limits) =>
      followed(repository, path, head, before, limits),
    );
    if (!committed) return null;
    let fate = committed;
    if (fate.deletedBy === undefined && !(await this.#files.has(checkout, fate.path))) {
      const at = fate.path;
      const changed = await this.#ask(`status ${root}`, (limits) => uncommitted(root, limits));
      fate = (await this.#keep([root, head, changed, at], (limits) =>
        followedUncommitted(root, at, limits),
      ))!;
    }
    if (fate.deletedBy === undefined) return { checkout, path: fate.path };
    return { state: "deleted", path: fate.path, by: fate.deletedBy };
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

  #headOf(root: string): Promise<string | null> {
    return this.#ask(`head ${root}`, (limits) => headOf(root, limits));
  }

  /** What git says now; whoever asks the same meanwhile gets the same answer. */
  #ask<T extends string | null>(
    question: string,
    ask: (limits: { signal: AbortSignal }) => Promise<T>,
  ): Promise<T> {
    const running = this.#asked.get(question);
    if (running) return running as Promise<T>;
    const answer = this.#limited(ask).finally(() => this.#asked.delete(question));
    this.#asked.set(question, answer);
    return answer;
  }

  /**
   * What git found out once, and doesn't have to again. Nor is a search tried again that
   * took too long: each opening of its Page would wait as long.
   */
  #keep(
    by: readonly string[],
    search: (limits: { signal: AbortSignal }) => Promise<Fate | null>,
  ): Promise<Fate | null> {
    const key = by.join("\0");
    let found = this.#kept.get(key);
    if (!found) {
      if (this.#kept.size >= keptAtMost) this.#kept.clear();
      found = this.#limited(search);
      this.#kept.set(key, found);
    }
    return found;
  }

  async #limited<T>(work: (limits: { signal: AbortSignal }) => Promise<T>): Promise<T> {
    if (this.#searching >= searchesAtOnce) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else this.#searching += 1;
    try {
      const longEnough = AbortSignal.timeout(longestSearchMs);
      return await work({ signal: AbortSignal.any([this.#stopping.signal, longEnough]) });
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#searching -= 1;
    }
  }
}
