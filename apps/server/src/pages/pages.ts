// Pages: the server owns every document. Tabs, phones and agents hand it their
// changes; it puts them in order, keeps each with who made it and when, and
// passes it on (docs/adr/0008-pages-live-in-looms-database.md). Every change
// goes through `#change`, which saves it with all that follows from it in one
// transaction (save-steps.ts) and tells those who watch once that has worked.

import { randomUUID } from "node:crypto";
import type { Node } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import {
  movePage,
  pagesIn,
  placeOfTarget,
  positionOnTop,
  workspaceStateFacts,
  type Page,
  type PageAuthor,
  type PageChange,
  type PageEdit,
  type PagePlace,
  type PageSnapshot,
  type PageTarget,
  type Workspace,
} from "@loom/contract";
import {
  emptyPage,
  formatAfter,
  migratePage,
  pageMigrations,
  pageSchema,
  readPage,
  type PageDoc,
  type PageMigration,
} from "@loom/pages";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import { PageError } from "./page-error.ts";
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
  parent_id: string | null;
  position: number;
  title: string;
  icon: string | null;
  doc: string;
  format: number;
  version: number;
  created_at: number;
  updated_at: number;
}

interface ChangeRow {
  id: number;
  at: number;
  author: PageAuthor["kind"];
  author_id: string | null;
  client: string | null;
  edit: string;
  version: number | null;
}

const listed =
  "id, project_id, workspace_id, parent_id, position, title, icon, created_at, updated_at";

const fromRow = (row: Omit<PageRow, "doc" | "format" | "version">): Page => ({
  id: row.id,
  projectId: row.project_id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  position: row.position,
  title: row.title,
  icon: row.icon,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const authorOf = ({ author, author_id: id }: ChangeRow): PageAuthor =>
  author === "person"
    ? { kind: "person", ...(id === null ? {} : { deviceId: id }) }
    : author === "session"
      ? { kind: "session", sessionId: id! }
      : { kind: "loom" };

const changeFrom = (row: ChangeRow): PageChange => ({
  id: row.id,
  at: row.at,
  by: authorOf(row),
  client: row.client,
  edit: JSON.parse(row.edit) as PageEdit,
});

/** Who hands a change in, and from which open copy. */
export interface ChangedBy {
  by: PageAuthor;
  client: string | null;
}

/** What to change: the text by steps on its newest version, or what is beside it. */
type Edit =
  | { type: "steps"; steps: readonly Step[] }
  | { type: "title"; title: string }
  | { type: "icon"; icon: string | null }
  | { type: "moved"; to: PageTarget };

/** One change as it is saved. */
interface Saved {
  page: Page;
  doc: Node;
  version: number;
  change: PageChange;
  /** Other Pages whose place it changed. */
  along: readonly Page[];
}

/** Makes one change inside the transaction of `#change`. */
type Changing = (pageId: string, edit: Edit, by: ChangedBy) => Saved;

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
    this.live = new LiveList(() => this.list());
    if (!this.#db.readOnly) this.#migrate(migrations);
  }

  /** Every Page without its text, the oldest first. */
  list(): Page[] {
    return this.#db
      .all<PageRow>(`SELECT ${listed} FROM pages ORDER BY created_at, rowid`)
      .map(fromRow);
  }

  /** Makes an empty Page, on top of what is there. */
  create(
    { title = "", ...where }: PagePlace & { title?: string | undefined },
    by: ChangedBy,
  ): Page {
    const pages = this.list();
    const place = this.#placeOf(pages, { in: where });
    const at = this.#now();
    const page: Page = {
      ...place,
      position: positionOnTop(pagesIn(pages, place)),
      id: randomUUID(),
      title,
      icon: null,
      createdAt: at,
      updatedAt: at,
    };
    const doc = emptyPage();
    this.#db.write((tx) => {
      tx.run(
        `INSERT INTO pages (id, project_id, workspace_id, parent_id, position, title, doc, format, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        page.id,
        page.projectId,
        page.workspaceId,
        page.parentId,
        page.position,
        page.title,
        JSON.stringify(doc),
        this.#format,
        at,
        at,
      );
      this.#afterSave(tx, page, readPage(doc), { type: "made" }, by, at);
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
      changeId: change(pageId, { type: "title", title }, by).change.id,
    }));
  }

  setIcon(pageId: string, icon: string | null, by: ChangedBy): Page {
    return this.#change((change) => change(pageId, { type: "icon", icon }, by).page);
  }

  /** Moves a Page, with everything inside it. */
  move(pageId: string, to: PageTarget, by: ChangedBy): Page {
    return this.#change((change) => change(pageId, { type: "moved", to }, by).page);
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
        return saved;
      }),
    );
    for (const { page, doc, version, change, along } of made) {
      const watched = this.#watched.get(page.id);
      if (watched) {
        if (watched.stream.subscriberCount > 0) watched.doc = { version, node: doc };
        watched.stream.publish(change);
      }
      const told = this.#toldAt.get(page.id) ?? 0;
      if (change.edit.type !== "steps" || page.updatedAt - told >= listEveryMs) {
        this.#tellLists(page);
      }
      for (const each of along) this.#tellLists(each);
    }
    return result;
  }

  #save(tx: WriteTransaction, pageId: string, edit: Edit, by: ChangedBy): Saved {
    const row = this.#row(pageId);
    if (edit.type === "moved") return this.#saveMove(tx, row, edit.to, by);
    let doc = this.#docOf(row);
    let { version, title, icon } = row;
    let kept: PageEdit;
    if (edit.type === "steps") {
      kept = {
        type: "steps",
        version,
        steps: edit.steps.map((step) => step.toJSON() as { stepType: string }),
      };
      doc = withSteps(doc, edit.steps);
      version += edit.steps.length;
    } else if (edit.type === "title") {
      kept = { type: "title", title: edit.title, before: title };
      title = edit.title;
    } else {
      kept = { type: "icon", icon: edit.icon, before: icon };
      icon = edit.icon;
    }
    const page: Page = { ...fromRow(row), title, icon, updatedAt: this.#now() };
    tx.run(
      "UPDATE pages SET title = ?, icon = ?, doc = ?, version = ?, updated_at = ? WHERE id = ?",
      title,
      icon,
      JSON.stringify(doc.toJSON()),
      version,
      page.updatedAt,
      pageId,
    );
    const change = this.#afterSave(tx, page, doc, kept, by, page.updatedAt);
    return { page, doc, version, change, along: [] };
  }

  /** A Page's new place, and that of all in it. What it says stays, so its `updatedAt` does. */
  #saveMove(tx: WriteTransaction, row: PageRow, to: PageTarget, by: ChangedBy): Saved {
    const pages = this.list();
    this.#placeOf(pages, to);
    const moved = movePage(pages, row.id, to);
    if (moved === "not-found") throw new PageError("not-found", `There's no Page ${row.id}`);
    if (moved === "inside-itself") {
      throw new PageError("conflict", "A Page can't go into itself, or into a Page inside it.");
    }
    for (const { id, projectId, workspaceId, parentId, position } of moved) {
      tx.run(
        "UPDATE pages SET project_id = ?, workspace_id = ?, parent_id = ?, position = ? WHERE id = ?",
        projectId,
        workspaceId,
        parentId,
        position,
        id,
      );
    }
    const [page, ...along] = moved as [Page, ...Page[]];
    const doc = this.#docOf(row);
    const kept: PageEdit = { type: "moved", to: spotOf(page), before: spotOf(fromRow(row)) };
    const change = this.#afterSave(tx, page, doc, kept, by, this.#now());
    return { page, doc, version: row.version, change, along };
  }

  /** What follows from every save, in its transaction. Answers with the change as it is kept. */
  #afterSave(
    tx: WriteTransaction,
    page: Page,
    doc: Node,
    edit: PageEdit,
    by: ChangedBy,
    at: number,
  ): PageChange {
    const change = { at, ...by, edit };
    for (const step of saveSteps) step(tx, { page, doc, format: this.#format, change });
    return { id: this.#newestChange(page.id), ...change };
  }

  #newestChange(pageId: string): number {
    const row = this.#db.get<{ id: number | null }>(
      "SELECT max(id) AS id FROM page_changes WHERE page_id = ?",
      pageId,
    );
    return row?.id ?? 0;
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
      changeId: this.#newestChange(pageId),
      title,
      format,
      doc: JSON.parse(doc) as PageDoc,
      version,
    };
  }

  /** The place a Page would go to, which has to be there and to take Pages. */
  #placeOf(pages: readonly Page[], to: PageTarget): PagePlace {
    const place = placeOfTarget(pages, to);
    if (!place) throw new PageError("not-found", "There's no such Page to put it in or beside.");
    const { projectId, workspaceId } = place;
    if (!this.#hasProject(projectId)) {
      throw new PageError("not-found", `There's no Project ${projectId}`);
    }
    if (workspaceId === null) return place;
    const workspace = this.#workspace(workspaceId);
    if (!workspace || workspace.projectId !== projectId) {
      throw new PageError("not-found", `There's no Workspace ${workspaceId} in that Project`);
    }
    if (workspaceStateFacts[workspace.state].ended) {
      throw new PageError("conflict", "That Workspace is closed, so it takes no new Pages.");
    }
    return place;
  }

  /**
   * Brings Pages kept in an older format up to this build's, before anything
   * reads one. No steps lead from the old document to the new one, so the
   * version moves on by one that is none: a copy opened before is taken anew.
   */
  #migrate(migrations: readonly PageMigration[]): void {
    const older = this.#db.all<PageRow>("SELECT * FROM pages WHERE format < ?", this.#format);
    if (older.length === 0) return;
    this.#db.write((tx) => {
      for (const { id, doc, format } of older) {
        tx.run(
          "UPDATE pages SET doc = ?, format = ?, version = version + 1 WHERE id = ?",
          JSON.stringify(migratePage(JSON.parse(doc) as PageDoc, format, migrations)),
          this.#format,
          id,
        );
      }
    });
  }
}

const spotOf = ({ projectId, workspaceId, parentId, position }: Page) => ({
  projectId,
  workspaceId,
  parentId,
  position,
});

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
