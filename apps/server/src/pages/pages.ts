// Pages: the server owns every document. Tabs, phones and agents hand it their
// changes; it puts them in order, keeps each with who made it and when, and
// passes it on (docs/adr/0008-pages-live-in-looms-database.md). Every change
// goes through `#change`, which saves it with all that follows from it in one
// transaction (save-steps.ts) and tells those who watch once that has worked.

import { randomUUID } from "node:crypto";
import type { Node } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import {
  workspaceStateFacts,
  type OpenedVersion,
  type Page,
  type PageChange,
  type PageEdit,
  type PagePlace,
  type PageSnapshot,
  type PageVersion,
  type Workspace,
} from "@loom/contract";
import {
  emptyPage,
  formatAfter,
  migratePage,
  pageMigrations,
  pageSchema,
  readPage,
  stepsBetween,
  type PageDoc,
  type PageMigration,
} from "@loom/pages";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import { changeFrom, type ChangeRow } from "./change-row.ts";
import { PageError } from "./page-error.ts";
import { PageHistory, type MadeBy } from "./page-history.ts";
import { saveSteps } from "./save-steps.ts";

export interface PagesOptions {
  db: Database;
  hasProject: (id: string) => boolean;
  workspace: (id: string) => Workspace | undefined;
  now: () => number;
  /** From format 1 on. Default: this build's. */
  migrations?: readonly PageMigration[];
}

interface PageRow {
  id: string;
  project_id: string;
  workspace_id: string | null;
  title: string;
  doc: string;
  format: number;
  version: number;
  created_at: number;
  updated_at: number;
}

const listed = "id, project_id, workspace_id, title, created_at, updated_at";

const fromRow = (row: Omit<PageRow, "doc" | "format" | "version">): Page => ({
  id: row.id,
  projectId: row.project_id,
  workspaceId: row.workspace_id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Who hands a change in, and from which open copy. */
export interface ChangedBy extends MadeBy {
  client: string | null;
}

/** What to change: the text by steps on its newest version, or what is beside it. */
type Edit = { type: "steps"; steps: readonly Step[] } | { type: "title"; title: string };

/** A change as it was saved, and what the Page is after it. */
interface Saved {
  page: Page;
  doc: Node;
  version: number;
  change: PageChange;
  /** Whether the history has one Version more with it. */
  startsVersion: boolean;
}

/** Makes one change inside the transaction of `#change`. */
type Changing = (pageId: string, edit: Edit, by: ChangedBy) => PageChange;

/** How often a list hears that a Page's text changes, while it does. */
const listEveryMs = 60_000;

/** A Page that was opened: those who watch it, and while any do its document, read already. */
interface Watched {
  stream: LiveStream<PageSnapshot, PageChange>;
  doc?: { version: number; node: Node };
}

export class Pages {
  readonly live: LiveList<Page>;
  readonly #db: Database;
  readonly #hasProject: PagesOptions["hasProject"];
  readonly #workspace: PagesOptions["workspace"];
  readonly #now: () => number;
  readonly #format: number;
  readonly #history: PageHistory;
  readonly #watched = new Map<string, Watched>();
  /** When each Page last changed, as the lists were told. */
  readonly #toldAt = new Map<string, number>();

  constructor(options: PagesOptions) {
    this.#db = options.db;
    this.#hasProject = options.hasProject;
    this.#workspace = options.workspace;
    this.#now = options.now;
    const migrations = options.migrations ?? pageMigrations;
    this.#format = formatAfter(migrations);
    this.#history = new PageHistory(this.#db, migrations);
    this.live = new LiveList(() => this.list());
    if (this.#db.readOnly) return;
    this.#migrate(migrations);
    this.#history.keepFormat();
  }

  /** Every Page without its text, the oldest first. */
  list(): Page[] {
    return this.#db
      .all<PageRow>(`SELECT ${listed} FROM pages ORDER BY created_at, rowid`)
      .map(fromRow);
  }

  /** Makes an empty Page. */
  create(place: PagePlace, by: ChangedBy): Page {
    this.#checkPlace(place);
    const at = this.#now();
    const page: Page = { ...place, id: randomUUID(), title: "", createdAt: at, updatedAt: at };
    const doc = emptyPage();
    this.#db.write((tx) => {
      tx.run(
        `INSERT INTO pages (id, project_id, workspace_id, title, doc, format, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        page.id,
        page.projectId,
        page.workspaceId,
        page.title,
        JSON.stringify(doc),
        this.#format,
        at,
        at,
      );
      const made = { type: "made", content: { title: page.title, doc } } as const;
      this.#afterSave(tx, null, page, readPage(doc), made, by);
    });
    this.#tellLists(page);
    return page;
  }

  /** A Page's text and title, then every change to it. */
  follow(pageId: string, resumeFrom: string | undefined, signal?: AbortSignal) {
    this.#row(pageId);
    let watched = this.#watched.get(pageId);
    if (!watched) {
      const opened: Watched = {
        stream: new LiveStream({
          snapshot: () => this.#snapshot(pageId),
          // A window away for longer asks for what it missed.
          capacity: 256,
          onSubscribers: (count) => {
            if (count === 0) delete opened.doc;
          },
        }),
      };
      watched = opened;
      this.#watched.set(pageId, watched);
    }
    return watched.stream.follow(resumeFrom, signal);
  }

  /**
   * Adds steps made against `version` to the text, all or none. Not `accepted`
   * when others came first: they have to be made again on top of those.
   */
  write(
    { pageId, version, steps }: { pageId: string; version: number; steps: readonly unknown[] },
    by: ChangedBy,
  ): { accepted: boolean } {
    return this.#change((change) => {
      if (this.#row(pageId).version !== version) return { accepted: false };
      let read: Step[];
      try {
        read = steps.map((step) => Step.fromJSON(pageSchema, step));
      } catch {
        throw new PageError("invalid", "This change isn't one Loom knows.");
      }
      change(pageId, { type: "steps", steps: read }, by);
      return { accepted: true };
    });
  }

  retitle(pageId: string, title: string, by: ChangedBy): { changeId: number } {
    return this.#change((change) => ({
      changeId: change(pageId, { type: "title", title }, by).id,
    }));
  }

  /** A Page's Versions, the newest first: that one is the Page as it is now. */
  versions(pageId: string): PageVersion[] {
    this.#row(pageId);
    return this.#history.versions(pageId);
  }

  /** What a Version says, and the one before it. */
  version(pageId: string, versionId: number): OpenedVersion {
    return this.#history.open(this.#readableRow(pageId), versionId);
  }

  /**
   * The single changes a Version is made of, on what the Page said before them;
   * null once they aren't kept any more. Undo starts from here.
   */
  changesOf(pageId: string, versionId: number) {
    return this.#history.changesOf(this.#readableRow(pageId), versionId);
  }

  /** Makes the Page say what a Version said, as a new Version, by the smallest changes. */
  restore(pageId: string, versionId: number, by: ChangedBy): { restored: boolean } {
    return this.#change((change) => {
      const row = this.#readableRow(pageId);
      const { at, content } = this.#history.open(row, versionId);
      const steps = stepsBetween(this.#docOf(row), readPage(content.doc));
      const made: ChangedBy = { ...by, turn: randomUUID(), reason: { type: "restored", at } };
      if (steps.length > 0) change(pageId, { type: "steps", steps }, made);
      const retitled = content.title !== row.title;
      if (retitled) change(pageId, { type: "title", title: content.title }, made);
      return { restored: retitled || steps.length > 0 };
    });
  }

  /** Lets go of what the history no longer keeps. */
  thinOutHistory(): void {
    if (!this.#db.readOnly) this.#history.thinOut(this.#now());
  }

  /** The changes to the text since `version`, or null when they aren't all kept. */
  changesSince(pageId: string, version: number): PageChange[] | null {
    const { version: newest } = this.#row(pageId);
    const changes = this.#db
      .all<ChangeRow>(
        "SELECT * FROM page_changes WHERE page_id = ? AND version >= ? ORDER BY id",
        pageId,
        version,
      )
      .map(changeFrom);
    let reached = version;
    for (const { edit } of changes) {
      if (edit.type !== "steps" || edit.version !== reached) return null;
      reached += edit.steps.length;
    }
    return reached === newest ? changes : null;
  }

  /**
   * Runs `work` in one transaction: all the changes it makes, to one Page or to
   * several, or none. Whoever watches hears of them afterwards.
   */
  #change<T>(work: (change: Changing) => T): T {
    const made: Saved[] = [];
    const result = this.#db.write((tx) =>
      work((pageId, edit, by) => {
        const saved = this.#save(tx, pageId, edit, by);
        made.push(saved);
        return saved.change;
      }),
    );
    for (const { page, doc, version, change, startsVersion } of made) {
      const watched = this.#watched.get(page.id);
      if (watched) {
        if (watched.stream.subscriberCount > 0) watched.doc = { version, node: doc };
        watched.stream.publish(change);
      }
      const told = this.#toldAt.get(page.id) ?? 0;
      if (startsVersion || change.edit.type !== "steps" || page.updatedAt - told >= listEveryMs) {
        this.#tellLists(page);
      }
    }
    return result;
  }

  #save(tx: WriteTransaction, pageId: string, edit: Edit, by: ChangedBy): Saved {
    const row = this.#row(pageId);
    let doc = this.#docOf(row);
    let { version, title } = row;
    let kept: PageEdit;
    if (edit.type === "steps") {
      kept = {
        type: "steps",
        version,
        steps: edit.steps.map((step) => step.toJSON() as { stepType: string }),
      };
      doc = withSteps(doc, edit.steps);
      version += edit.steps.length;
    } else {
      kept = { type: "title", title: edit.title, before: title };
      title = edit.title;
    }
    const page: Page = { ...fromRow(row), title, updatedAt: this.#now() };
    tx.run(
      "UPDATE pages SET title = ?, doc = ?, version = ?, updated_at = ? WHERE id = ?",
      title,
      JSON.stringify(doc.toJSON()),
      version,
      page.updatedAt,
      pageId,
    );
    return { page, doc, version, ...this.#afterSave(tx, row, page, doc, kept, by) };
  }

  /**
   * What follows from every save, in its transaction; `before` is the Page as it
   * was, or null for a new one. Answers with the change as it is kept.
   */
  #afterSave(
    tx: WriteTransaction,
    before: PageRow | null,
    page: Page,
    doc: Node,
    edit: PageEdit,
    { by, client, turn, reason }: ChangedBy,
  ): Pick<Saved, "change" | "startsVersion"> {
    const change = { at: page.updatedAt, by, client, edit };
    for (const step of saveSteps) step(tx, { page, doc, format: this.#format, change });
    const startsVersion = this.#history.took(tx, page.id, before, {
      by,
      at: change.at,
      ...(turn === undefined ? {} : { turn }),
      ...(reason === undefined ? {} : { reason }),
    });
    return { change: { id: this.#history.newestChange(page.id), ...change }, startsVersion };
  }

  #tellLists(page: Page): void {
    this.#toldAt.set(page.id, page.updatedAt);
    this.live.upserted(page);
  }

  #row(pageId: string): PageRow {
    const row = this.#db.get<PageRow>("SELECT * FROM pages WHERE id = ?", pageId);
    if (!row) throw new PageError("not-found", `There's no Page ${pageId}`);
    return row;
  }

  /** The same, once it is sure that this build can read it. */
  #readableRow(pageId: string): PageRow {
    const row = this.#row(pageId);
    if (row.format !== this.#format) throw fromNewerLoom();
    return row;
  }

  #docOf({ id, version, format, doc }: PageRow): Node {
    const read = this.#watched.get(id)?.doc;
    if (read?.version === version) return read.node;
    if (format !== this.#format) throw fromNewerLoom();
    try {
      return readPage(JSON.parse(doc));
    } catch {
      throw fromNewerLoom();
    }
  }

  /** As it is kept, unread, so a window that knows more than this build can still show it. */
  #snapshot(pageId: string): PageSnapshot {
    const { title, format, doc, version } = this.#row(pageId);
    return {
      changeId: this.#history.newestChange(pageId),
      title,
      format,
      doc: JSON.parse(doc) as PageDoc,
      version,
    };
  }

  #checkPlace({ projectId, workspaceId }: PagePlace): void {
    if (!this.#hasProject(projectId)) {
      throw new PageError("not-found", `There's no Project ${projectId}`);
    }
    if (workspaceId === null) return;
    const workspace = this.#workspace(workspaceId);
    if (!workspace || workspace.projectId !== projectId) {
      throw new PageError("not-found", `There's no Workspace ${workspaceId} in that Project`);
    }
    if (workspaceStateFacts[workspace.state].ended) {
      throw new PageError("conflict", "That Workspace is closed, so it takes no new Pages.");
    }
  }

  /**
   * Brings Pages kept in an older format up to this build's, before anything
   * reads one. No steps lead from the old document to the new one, so the
   * version moves on by one that is none: a copy opened before is taken anew.
   * The single changes are carried along, for Undo.
   */
  #migrate(migrations: readonly PageMigration[]): void {
    const older = this.#db.all<PageRow>("SELECT * FROM pages WHERE format < ?", this.#format);
    if (older.length === 0) return;
    this.#db.write((tx) => {
      for (const row of older) {
        const doc = migratePage(JSON.parse(row.doc) as PageDoc, row.format, migrations);
        const version = row.version + 1;
        this.#history.carryAlong(tx, row, doc, version);
        tx.run(
          "UPDATE pages SET doc = ?, format = ?, version = ? WHERE id = ?",
          JSON.stringify(doc),
          this.#format,
          version,
          row.id,
        );
      }
    });
  }
}

const fromNewerLoom = () =>
  new PageError("conflict", "A newer Loom wrote this Page, and this one can't read it.");

/** The document after the steps, which all have to fit. */
function withSteps(doc: Node, steps: readonly Step[]): Node {
  try {
    let after = doc;
    for (const step of steps) {
      const result = step.apply(after);
      if (!result.doc) throw new Error(result.failed ?? "The step failed");
      after = result.doc;
    }
    after.check();
    return after;
  } catch {
    throw new PageError("invalid", "This change doesn't fit the Page.");
  }
}
