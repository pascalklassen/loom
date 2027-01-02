// Exports: Pages written out when the person asks for it, as one Loom file to import
// again (docs/adr/0028-a-loom-file-holds-pages-as-they-are-kept.md) or as Markdown files to
// read without Loom (docs/adr/0008-pages-live-in-looms-database.md). One at a time, of Loom
// as it was when it began: what changes or is deleted meanwhile doesn't show in it.
//
// Into a folder, all is written under a name that says it is unfinished, and gets its
// own name last, so a folder or file by that name is always whole. One that stops or fails
// is removed again. A browser gets one file, made while it fetches it.

import { randomUUID } from "node:crypto";
import { lstat, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import {
  hasRepository,
  loomFileEnding,
  pagesOfLoomFile,
  workspaceStateFacts,
  type CheckoutRef,
  type Day,
  type ExportAs,
  type ExportOf,
  type ExportStarted,
  type ExportStatus,
  type FileNow,
  type FileNowInput,
  type Page,
  type Workspace,
} from "@loom/contract";
import { t } from "@loom/language";
import { fileLinksIn, type FileLinkIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { createFileExclusive, moveFinished, syncFile, writeUnfinished } from "../atomic-file.ts";
import type { Attachments } from "../attachments/attachments.ts";
import { inWords } from "../backups/backup-error.ts";
import { folderAt } from "../backups/backups.ts";
import type { Database } from "../db/database.ts";
import { filesNow } from "../files/files-now.ts";
import { LiveStream } from "../live-stream.ts";
import { loomFile } from "../loom-file/loom-file-written.ts";
import { PageError } from "../pages/page-error.ts";
import { linkNameIn } from "../pages/link-names.ts";
import { Pages } from "../pages/pages.ts";
import { leadsInto } from "../paths.ts";
import { Projects } from "../projects/projects.ts";
import { copiedPage } from "./copied-page.ts";
import { exportedFiles, type ExportedFile } from "./exported-files.ts";
import { numbered } from "./file-names.ts";
import { layoutOf, type Layout, type Tree } from "./layout.ts";
import { zipOf } from "./zip.ts";
import { SpokenError } from "../settings/spoken-error.ts";
import { nameOfGone, titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";

/** An export the server refuses, with a message fit to show the person. */
export class ExportError extends SpokenError {
  readonly reason: "invalid" | "conflict" | "not-found";

  constructor(reason: ExportError["reason"], say: () => string) {
    super(say);
    this.name = "ExportError";
    this.reason = reason;
  }
}

export interface ExportsOptions {
  db: Database;
  /** Loom's own, which no export goes into. */
  dataDir: string;
  now: () => number;
  today: () => Day;
  /** The last migration without which a Loom can't read what this one keeps. */
  needs: string;
  attachments: Pick<Attachments, "open">;
  /** As they are now: which of them has a file that a Page links to. */
  workspace: (id: string) => Workspace | undefined;
  fileNow: (link: FileNowInput) => Promise<FileNow>;
}

/** A browser that hasn't fetched its file by then won't. */
const fetchedWithinMs = 60_000;
/** For so long at most a copy of a Page waits for git to say where linked files are. */
const copyWaitsMs = 2_000;
/** While it runs, those who watch hear of it this often. */
const tellEveryMs = 200;
/** A drive that hangs doesn't keep Loom from closing. */
const closingMs = 5_000;

/** What Loom held at one moment. */
interface Held extends Tree {
  textOf: (pageId: string) => Node | null;
}

/** The one under way. */
interface Run {
  /** Loom as it was when it began. */
  db: Database;
  as: ExportAs;
  /** As the status has it. */
  name: string;
  files: AsyncGenerator<ExportedFile>;
  stopping: AbortController;
  /** Its zip file on the way to the browser. */
  sending?: Readable;
  /** Ends the wait for the browser. */
  waiting?: NodeJS.Timeout;
  /** Resolves once nothing of it runs any more. */
  over: Promise<void>;
}

export class Exports {
  readonly live: LiveStream<ExportStatus | null, ExportStatus | null>;
  readonly #options: ExportsOptions;
  #status: ExportStatus | null = null;
  #run: Run | null = null;
  /** While it is looked whether one can begin. */
  #beginning = false;
  #closed = false;
  #toldAt = 0;

  constructor(options: ExportsOptions) {
    this.#options = options;
    this.live = new LiveStream({ snapshot: () => this.#status, capacity: 16 });
  }

  /** Whether one is under way. */
  get running(): boolean {
    return this.#run !== null;
  }

  async start({
    of,
    as,
    folder,
    anyName = false,
  }: {
    of: ExportOf;
    as: ExportAs;
    folder?: string | undefined;
    anyName?: boolean | undefined;
  }): Promise<ExportStarted> {
    if (this.#beginning || this.#run || this.#closed) {
      throw new ExportError("conflict", () => t("refused.others.oneExport"));
    }
    this.#beginning = true;
    try {
      const into = folder === undefined ? null : await this.#folderAt(folder);
      const db = this.#options.db.asOfNow();
      try {
        const held = this.#heldIn(db);
        const layout = forThePerson(db, () => layoutOf(of, held));
        if (!layout) throw new ExportError("not-found", () => t("refused.others.nothingToExport"));
        const ending = endingOf(as);
        const name = `${layout.name}${ending}`;
        if (into !== null && !anyName && (await isThere(join(into, name)))) {
          db.close();
          const free = await freeName(into, layout.name, ending);
          return { began: false, folder: join(into, name), free };
        }
        return { began: true, status: this.#begin({ of, as }, into, db, held, layout) };
      } catch (error) {
        db.close();
        throw error;
      }
    } finally {
      this.#beginning = false;
    }
  }

  async #folderAt(input: string): Promise<string> {
    const folder = await folderAt(input);
    if (await leadsInto(this.#options.dataDir, folder)) {
      throw new ExportError("invalid", () => t("refused.others.exportFolder"));
    }
    return folder;
  }

  /** What Loom holds in a database, by the same rules as everywhere. */
  #heldIn(db: Database): Held {
    const projects = new Projects(db);
    const pages = new Pages({
      db,
      hasProject: (id) => projects.get(id) !== undefined,
      workspace: this.#options.workspace,
      now: this.#options.now,
    });
    return {
      projects: projects.list(),
      pages: pages.list(),
      textOf: (pageId: string) => {
        try {
          return pages.read(pageId);
        } catch (error) {
          // One Page doesn't keep all others from the person.
          console.error(`[export] The text of the Page ${pageId}:`, error);
          return null;
        }
      },
      workspaceTitle: (id: string) =>
        linkNameIn(db, { kind: "workspace", id }) ?? nameOfGone("workspace"),
    };
  }

  #begin(
    { of, as }: { of: ExportOf; as: ExportAs },
    into: string | null,
    db: Database,
    held: Held,
    layout: Layout,
  ): ExportStatus {
    const inLoomFile = as === "loom" ? pagesOfLoomFile(of, held.pages) : [];
    const status: ExportStatus = {
      id: randomUUID(),
      of,
      as,
      name: layout.name,
      into,
      state: "running",
      pages: { done: 0, all: as === "loom" ? inLoomFile.length : layout.pages.size },
      size: 0,
      missing: 0,
      unread: [],
      folder: null,
      why: null,
      left: null,
    };
    this.#status = status;
    const stopping = new AbortController();
    const withFiles = new Set(held.projects.filter(hasRepository).map(({ id }) => id));
    const unread = (title: string) =>
      this.#tell(run, ({ unread: others }) => ({ unread: [...others, title] }));
    const source = {
      db,
      textOf: held.textOf,
      attachments: this.#options.attachments,
      signal: stopping.signal,
    };
    const told = {
      pageDone: () =>
        this.#tell(run, ({ pages: { done, all } }) => ({ pages: { done: done + 1, all } })),
      missing: () => this.#tell(run, ({ missing }) => ({ missing: missing + 1 })),
    };
    const files =
      as === "loom"
        ? loomFile({
            ...source,
            name: nameOf(of, held) ?? layout.name,
            madeAt: this.#options.now(),
            needs: this.#options.needs,
            projects: held.projects,
            all: held.pages,
            pages: inLoomFile,
            told: {
              ...told,
              unread: (page) => unread(forThePerson(db, () => titleInWords(page))),
            },
          })
        : exportedFiles({
            ...source,
            pages: held.pages,
            layout,
            today: this.#options.today(),
            fileNow: (page, link) =>
              withFiles.has(link.to.projectId) ? this.#fileNow(page, link) : null,
            told: { ...told, unread },
          });
    const run: Run = { db, as, name: layout.name, files, stopping, over: Promise.resolve() };
    this.#run = run;
    if (into === null) {
      run.waiting = setTimeout(
        () =>
          this.#end(run, {
            state: "failed",
            why: this.#say(() => t("server.exports.neverFetched")),
          }),
        fetchedWithinMs,
      );
    } else run.over = this.#writeInto(run, into);
    this.live.publish(this.#status);
    return this.#status;
  }

  /**
   * One Page's Markdown for the clipboard, as an export would write it, but that what is
   * Loom's leads back to it: to the address where the window that asks has it.
   */
  async markdownOf(pageId: string, origin: string): Promise<string> {
    const { db, today, workspace } = this.#options;
    const read = () => {
      const held = this.#heldIn(db);
      const page = held.pages.find(({ id }) => id === pageId);
      if (!page) throw new PageError("not-found", () => t("refused.pages.noPage", { id: pageId }));
      return { held, page, doc: held.textOf(pageId) };
    };
    const { page, doc } = read();
    const withFiles = new Set(
      new Projects(db)
        .list()
        .filter(hasRepository)
        .map(({ id }) => id),
    );
    const files = await filesNow(
      doc ? fileLinksIn(doc) : [],
      (link) => (withFiles.has(link.to.projectId) ? this.#fileNow(page, link) : null),
      { forMs: copyWaitsMs },
    );
    // After the wait, so that all of it is of one moment.
    const now = read();
    return copiedPage({
      db,
      pages: now.held.pages,
      today: today(),
      page: now.page,
      doc: now.doc,
      files,
      origin,
      projectOf: (id) => workspace(id)?.projectId ?? null,
    });
  }

  /** A file of the Page's own Workspace is meant as that has it, while it is open. */
  #fileNow({ workspaceId }: Page, { to, words }: FileLinkIn): Promise<FileNow> {
    const workspace = workspaceId === null ? undefined : this.#options.workspace(workspaceId);
    const own =
      workspace?.projectId === to.projectId && !workspaceStateFacts[workspace.state].ended;
    const checkout: CheckoutRef = own ? { workspaceId: workspace.id } : { projectId: to.projectId };
    return this.#options.fileNow({ checkout, path: to.path, lines: to.lines, words });
  }

  async stop(id: string): Promise<ExportStatus | null> {
    if (this.#status?.id === id) await this.#cutShort({ state: "stopped" });
    return this.#status;
  }

  /** Ends the one under way, and resolves once nothing of it runs. */
  async #cutShort(end: Partial<ExportStatus>): Promise<void> {
    const run = this.#run;
    if (!run) return;
    run.stopping.abort();
    // A browser that takes nothing more would hold up what waits for it.
    if (this.#status?.into === null) {
      this.#end(run, end);
      run.sending?.destroy(new Error("The export was stopped"));
    }
    await run.over;
  }

  /** Before the database closes. One that runs is stopped. */
  async close(): Promise<void> {
    this.#closed = true;
    let timer: NodeJS.Timeout | undefined;
    const enough = new Promise<void>((done) => (timer = setTimeout(done, closingMs)));
    await Promise.race([this.#cutShort({ state: "stopped" }), enough]);
    clearTimeout(timer);
  }

  #say(say: () => string): string {
    return forThePerson(this.#options.db, say);
  }

  // -- into a folder

  async #writeInto(run: Run, into: string): Promise<void> {
    let unfinished: string | null = null;
    const ending = endingOf(run.as);
    try {
      const name = this.#say(() => t("server.exports.unfinished", { name: run.name }));
      if (run.as === "loom") {
        unfinished = await newFile(into, name, ending);
        await writeUnfinished(unfinished, 0, this.#counted(run, this.#asZip(run)), Infinity);
        await syncFile(unfinished);
      } else {
        unfinished = await newFolder(into, name);
        await this.#writeFiles(run, unfinished);
      }
      run.stopping.signal.throwIfAborted();
      const folder = join(into, await freeName(into, run.name, ending));
      await moveFinished(unfinished, folder);
      this.#end(run, { state: "done", folder });
    } catch (error) {
      const left = unfinished === null ? null : await leftOf(unfinished);
      if (run.stopping.signal.aborted) return this.#end(run, { state: "stopped", left });
      console.error("[export] It failed:", error);
      this.#end(run, { state: "failed", why: this.#say(() => inWords(error)), left });
    }
  }

  async #writeFiles(run: Run, folder: string): Promise<void> {
    const made = new Set([folder]);
    for await (const { path, content } of run.files) {
      const to = join(folder, ...path.split("/"));
      if (!made.has(dirname(to))) {
        await mkdir(dirname(to), { recursive: true });
        made.add(dirname(to));
      }
      const bytes = typeof content === "string" ? [Buffer.from(content)] : content.read();
      await writeUnfinished(to, 0, this.#counted(run, bytes), Infinity);
    }
  }

  /** All of it as one file: the folder of Markdown files in it, or what a Loom file holds. */
  #asZip(run: Run): AsyncGenerator<Uint8Array> {
    const inFolder = async function* () {
      for await (const { path, content } of run.files) {
        yield { path: run.as === "loom" ? path : `${run.name}/${path}`, content };
      }
    };
    return zipOf(inFolder(), new Date(this.#options.now()));
  }

  /** The same bytes, counted as they go. */
  async *#counted(
    run: Run,
    bytes: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
  ): AsyncGenerator<Uint8Array> {
    for await (const chunk of bytes) {
      yield chunk;
      this.#tell(run, ({ size }) => ({ size: size + chunk.length }));
    }
  }

  // -- to a browser

  /** The file of the export that waits to be fetched, once; null for any other. */
  send(id: string, { peek }: { peek: boolean }): { name: string; bytes: Readable | null } | null {
    const run = this.#run;
    if (!run || this.#status?.id !== id || this.#status.into !== null || run.sending) return null;
    const name = `${run.name}${run.as === "loom" ? loomFileEnding : ".zip"}`;
    if (peek) return { name, bytes: null };
    clearTimeout(run.waiting);
    const over = Promise.withResolvers<void>();
    run.over = over.promise;
    run.sending = Readable.from(this.#zipped(run), { objectMode: false });
    run.sending.once("close", () => {
      // Nothing happens when it came to its end.
      this.#end(run, { state: "failed", why: this.#say(() => t("server.exports.cutOff")) });
      over.resolve();
    });
    return { name, bytes: run.sending };
  }

  async *#zipped(run: Run): AsyncGenerator<Uint8Array> {
    try {
      yield* this.#counted(run, this.#asZip(run));
      this.#end(run, { state: "done" });
    } catch (error) {
      if (!run.stopping.signal.aborted && !run.sending?.destroyed) {
        console.error("[export] It failed:", error);
        this.#end(run, { state: "failed", why: this.#say(() => inWords(error)) });
      }
      // Not a proper end, or the browser would keep half a file as a whole one.
      throw error;
    }
  }

  // -- what is said of it, for as long as it is the one under way: one that was stopped
  // may still be ending while the next one runs.

  #tell(run: Run, change: (now: ExportStatus) => Partial<ExportStatus>): void {
    if (run !== this.#run || !this.#status) return;
    this.#status = { ...this.#status, ...change(this.#status) };
    if (performance.now() - this.#toldAt < tellEveryMs) return;
    this.#toldAt = performance.now();
    this.live.publish(this.#status);
  }

  #end(run: Run, end: Partial<ExportStatus>): void {
    if (run !== this.#run || !this.#status) return;
    clearTimeout(run.waiting);
    this.#run = null;
    this.#status = { ...this.#status, ...end };
    this.live.publish(this.#status);
    // Whatever still asks it is over by then, one way or the other.
    void run.over.finally(() => run.db.close());
  }
}

/** Whether anything has this name, a link that leads nowhere included. */
async function isThere(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** What the name of what lies in a folder ends with. */
const endingOf = (as: ExportAs): string => (as === "loom" ? loomFileEnding : "");

/** What was exported, as the person calls it; null for everything. */
function nameOf(of: ExportOf, { pages, projects }: Held): string | null {
  if (of.kind === "everything") return null;
  const named =
    of.kind === "page"
      ? pages.find(({ id }) => id === of.id)?.title
      : projects.find(({ id }) => id === of.id)?.name;
  return named?.trim() || null;
}

/** The name, or with a number behind it the first one nothing in the folder has. */
async function freeName(folder: string, name: string, ending: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const free = `${numbered(name, count)}${ending}`;
    if (!(await isThere(join(folder, free)))) return free;
  }
}

/** Makes an empty file that wasn't there, as `newFolder` does a folder. */
async function newFile(folder: string, name: string, ending: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const path = join(folder, `${numbered(name, count)}${ending}`);
    if (await createFileExclusive(path, "")) return path;
  }
}

/** Makes a folder that wasn't there: what an export that was cut off left stays as it is. */
async function newFolder(folder: string, name: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const path = join(folder, numbered(name, count));
    try {
      await mkdir(path);
      return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

/** Removes a folder or file an export made. Answers what is left of it, as far as that can be told. */
async function leftOf(folder: string): Promise<ExportStatus["left"]> {
  try {
    // Without `force`, which takes a folder on a drive that is gone for one that is removed.
    await rm(folder, { recursive: true, maxRetries: 5, retryDelay: 100 });
    return null;
  } catch (error) {
    console.error(`[export] ${folder} can't be removed:`, error);
    return { folder, seen: await isThere(folder).catch(() => false) };
  }
}
