// The person's own themes: one file each in `<home>/loom/themes`, which they
// change in any editor. While a client follows the list, Loom looks at the
// folder a few times a second, so a save shows in every open Loom.
//
// It looks instead of waiting for the platform's change events: the folder may
// not be there yet, or be deleted and made again, and an editor saves by
// writing a new file over the old one, or by emptying it and writing it anew.
// What is wrong in between lasts a moment, so trouble is told only once it has
// stood for a while. A file that reads well shows at once.
//
// A theme's file is data from outside. Only plain files that lie in the folder
// itself are read, never what a link leads to, and only up to a size no theme
// comes near.

import { constants, type BigIntStats } from "node:fs";
import { lstat, mkdir, open, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  readTheme,
  themeSchema,
  themeSchemaFile,
  type NewTheme,
  type OwnTheme,
  type ThemeFault,
} from "@loom/contract";
import { t } from "@loom/language";
import { createFileExclusive, writeFileAtomic } from "../atomic-file.ts";
import { LiveList } from "../live-list.ts";
import type { Reader } from "../databases/database-table.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { jsonProblem } from "./json-problem.ts";

const lookEveryMs = 250;
/** How long trouble has to stand before it is told. */
const troubleAfterMs = 600;
/** Some twenty times a theme with every value set. */
const mostBytes = 64 * 1024;
/** A save within the clock's own step looks like no change: a changed file is read a few more times. */
const readsAfterChange = 4;
const mostProblems = 30;

/** `<home>/loom/themes`, beside the default folder for Worktrees. */
export function defaultThemesDir(): string {
  return join(homedir(), "loom", "themes");
}

/** What was found under a name: a file's text, or why Loom doesn't read it. */
type Found = { text: string } | { refused: () => string };

export class Themes {
  readonly #db: Reader;
  readonly #dir: string;
  readonly #live: LiveList<OwnTheme>;
  /** What the clients have, by file name. */
  readonly #told = new Map<string, OwnTheme>();
  /** What was read last, and how often it was the same. */
  readonly #read = new Map<string, { stamp: string; found: Found; times: number }>();
  /** Trouble not told yet: what it is, and since when it stands. */
  readonly #trouble = new Map<string, { what: string; since: number }>();
  #looking: Promise<unknown> = Promise.resolve();
  #timer: ReturnType<typeof setTimeout> | null = null;
  #followed = false;
  /** Why the last look failed as a whole. */
  #failure = "";

  constructor(db: Reader, dir: string) {
    this.#db = db;
    this.#dir = dir;
    this.#live = new LiveList(() => this.#list(), {
      onSubscribers: (count) => {
        if (count === 0) return this.close();
        this.#followed = true;
        this.#lookLater();
      },
    });
  }

  /** The person's themes, then each change to one. */
  async *follow(resumeFrom: string | undefined, signal?: AbortSignal) {
    await this.#settle();
    yield* this.#live.follow(resumeFrom, signal);
  }

  /** Writes a short file for a new theme, under a name that is free, and answers with it. */
  async create(values: NewTheme): Promise<OwnTheme> {
    await mkdir(this.#dir, { recursive: true });
    await this.#writeSchema();
    for (let count = 1; ; count += 1) {
      const id = count === 1 ? "my-theme.json" : `my-theme-${count}.json`;
      const name = forThePerson(this.#db, () =>
        count === 1 ? t("server.themes.first") : t("server.themes.next", { number: String(count) }),
      );
      const text = JSON.stringify({ $schema: `./${themeSchemaFile}`, name, ...values }, null, 2);
      if (!(await createFileExclusive(join(this.#dir, id), `${text}\n`))) continue;
      await this.#look();
      const made = this.#told.get(id);
      if (!made) throw new Error(`${join(this.#dir, id)} was gone as soon as it was written.`);
      return made;
    }
  }

  /** Stops looking at the folder. */
  close(): void {
    this.#followed = false;
    if (this.#timer !== null) clearTimeout(this.#timer);
    this.#timer = null;
  }

  #list(): OwnTheme[] {
    return [...this.#told.values()].toSorted((a, b) => (a.id < b.id ? -1 : 1));
  }

  #lookLater(): void {
    this.#timer ??= setTimeout(() => {
      void this.#look().finally(() => {
        this.#timer = null;
        if (this.#followed) this.#lookLater();
      });
    }, lookEveryMs);
    this.#timer.unref();
  }

  /** Looks until no trouble waits to be told, so that a list doesn't leave out a broken file. */
  async #settle(): Promise<void> {
    await this.#look();
    const end = performance.now() + 3 * troubleAfterMs;
    while (this.#trouble.size > 0 && performance.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, lookEveryMs));
      await this.#look();
    }
  }

  /** Looks at the folder once and tells what changed. One look at a time; never rejects. */
  #look(): Promise<void> {
    const look = this.#looking.then(async () => {
      const found = await this.#findAll();
      for (const id of new Set([...found.keys(), ...this.#told.keys(), ...this.#trouble.keys()])) {
        this.#judge(id, found.get(id));
      }
    });
    this.#looking = look.then(
      () => (this.#failure = ""),
      (error: unknown) => {
        // Said once, not at every look.
        if (String(error) !== this.#failure) console.error(`[themes] ${this.#dir}:`, error);
        this.#failure = String(error);
      },
    );
    return this.#looking as Promise<void>;
  }

  /** Every theme's file, by its name. */
  async #findAll(): Promise<Map<string, Found>> {
    const all = new Map<string, Found>();
    for (const id of await namesIn(this.#dir)) {
      const found = await this.#find(id);
      if (found) all.set(id, found);
      else this.#read.delete(id);
    }
    return all;
  }

  /** What is under a name now; null for no file, a folder say. Read only if it changed. */
  async #find(id: string): Promise<Found | null> {
    try {
      return await this.#findPlainFile(id, join(this.#dir, id));
    } catch (error) {
      // One file Loom may not open keeps no other from showing.
      const { code = "" } = error as NodeJS.ErrnoException;
      return { refused: () => t("server.themes.cantOpen", { code }) };
    }
  }

  async #findPlainFile(id: string, path: string): Promise<Found | null> {
    const stats = await lstat(path, { bigint: true }).catch(unlessGone);
    if (!stats) return null;
    if (stats.isSymbolicLink()) {
      return { refused: () => t("server.themes.link") };
    }
    if (!stats.isFile()) return null;
    const stamp = stampOf(stats);
    const last = this.#read.get(id);
    if (last?.stamp === stamp && last.times >= readsAfterChange) return last.found;
    const found = await readPlainFile(path);
    if (!found) return null;
    this.#read.set(id, { stamp, found, times: last?.stamp === stamp ? last.times + 1 : 0 });
    return found;
  }

  /** Tells the clients of `id` as it is now, trouble only once it has stood for a while. */
  #judge(id: string, found: Found | undefined): void {
    const told = this.#told.get(id);
    const next = found && forThePerson(this.#db, () => this.#themeIn(id, found, told));
    if (same(next, told)) {
      this.#trouble.delete(id);
      return;
    }
    if (!next || next.broken) {
      const what = JSON.stringify(found ?? null);
      const known = this.#trouble.get(id);
      if (known?.what !== what) {
        this.#trouble.set(id, { what, since: performance.now() });
        return;
      }
      if (performance.now() - known.since < troubleAfterMs) return;
    }
    this.#trouble.delete(id);
    if (next) {
      this.#told.set(id, next);
      this.#live.upserted(next);
    } else if (told) {
      this.#told.delete(id);
      this.#live.removed(id);
    }
  }

  /** The theme a file holds; one that can't be read keeps the last version that worked. */
  #themeIn(id: string, found: Found, last: OwnTheme | undefined): OwnTheme {
    const path = join(this.#dir, id);
    const stem = id.slice(0, -".json".length);
    const broken = (line: number | null, message: string): OwnTheme => ({
      id,
      name: last?.name ?? stem,
      path,
      theme: last?.theme ?? null,
      broken: { line, message },
      problems: [],
    });
    if ("refused" in found) return broken(null, found.refused());
    let value: unknown;
    try {
      value = JSON.parse(found.text);
    } catch {
      const { line, message } = jsonProblem(found.text);
      return broken(line, message);
    }
    const { theme, faults } = readTheme(value);
    if (faults[0]?.at === "") return broken(1, inWords(faults[0].fault));
    return {
      id,
      name: theme.name ?? stem,
      path,
      theme,
      broken: null,
      // A name in the file can be as long as the file.
      problems: faults.slice(0, mostProblems).map(({ at, fault }) => ({
        at: at.length > 80 ? `${at.slice(0, 79)}…` : at,
        message: inWords(fault),
      })),
    };
  }

  /** What an editor suggests from. A theme works without it. */
  async #writeSchema(): Promise<void> {
    const text = `${JSON.stringify(themeSchema(), null, 2)}\n`;
    await writeFileAtomic(join(this.#dir, themeSchemaFile), text).catch((error: unknown) =>
      console.error("[themes] writing the schema:", error),
    );
  }
}

/** What is wrong with a value, in the language that is spoken. */
function inWords(fault: ThemeFault): string {
  if (fault.is !== "number" && fault.is !== "pixels") return t(`server.themes.${fault.is}`);
  const [least, most] = [String(fault.least), String(fault.most)];
  return t(`server.themes.${fault.is}`, { least, most });
}

/** The names in the folder that can be a theme's: none while there is no folder. */
async function namesIn(dir: string): Promise<string[]> {
  const names = (await readdir(dir).catch(unlessGone)) ?? [];
  return names.filter(
    (name) => name.endsWith(".json") && !name.startsWith(".") && name !== themeSchemaFile,
  );
}

/**
 * The text of a plain file, or null when it is something else by now. It can't
 * wait: `O_NONBLOCK` opens a pipe that took the file's place at once.
 */
async function readPlainFile(path: string): Promise<Found | null> {
  // Windows has neither flag, nor pipes in a folder.
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const file = await open(path, flags).catch(unlessGone);
  if (!file) return null;
  try {
    if (!(await file.stat()).isFile()) return null;
    const bytes = Buffer.alloc(mostBytes + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > mostBytes) return { refused: () => t("server.themes.tooLarge") };
    // Some editors on Windows start a file with a byte order mark.
    return { text: bytes.toString("utf8", 0, length).replace(/^\uFEFF/, "") };
  } finally {
    await file.close();
  }
}

/** Changes with every write, and with every file put in another's place. */
const stampOf = (stats: BigIntStats) =>
  [stats.ino, stats.size, stats.mtimeNs, stats.ctimeNs].join(":");

const same = (a: OwnTheme | undefined, b: OwnTheme | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Null for a file or a folder that isn't there (any more). */
function unlessGone(error: NodeJS.ErrnoException): null {
  if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
  throw error;
}
