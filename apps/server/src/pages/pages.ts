// Pages: the server owns every document. Tabs, phones and agents hand it their
// changes; it puts them in order, keeps each with who made it and when, and
// passes it on (docs/adr/0008-pages-live-in-looms-database.md). Every change
// goes through `#change`, which saves it with all that follows from it in one
// transaction (save-steps.ts) and tells those who watch once that has worked.
//
// A deleted Page keeps its row, in the Trash (`src/trash`): it is in no list
// and can't be changed, but for what a window that had it open still sends, so
// that no typing is lost.
//
// What a window sends has a number of its own, so that it is made once, however
// often it is sent (`page_copies`).

import { randomUUID } from "node:crypto";
import type { Node } from "@tiptap/pm/model";
import { Step } from "@tiptap/pm/transform";
import {
  directlyIn,
  movePage,
  pagesAbove,
  pagesFromTheTop,
  pagesIn,
  pageTitle,
  pagesUnder,
  placeOfTarget,
  positionOnTop,
  workspaceStateFacts,
  type LeftAlone,
  type MoveTarget,
  type OpenedVersion,
  type Page,
  type PageChange,
  type PageEdit,
  type PagePlace,
  type PageSnapshot,
  type PageTarget,
  type PageVersion,
  type Workspace,
} from "@loom/contract";
import {
  emptyPage,
  formatAfter,
  migratePage,
  pageMigrations,
  pageSchema,
  pagesLinkedIn,
  readPage,
  stepsBetween,
  type PageDoc,
  type PageMigration,
} from "@loom/pages";
import type { Database, WriteTransaction } from "../db/database.ts";
import { LiveList } from "../live-list.ts";
import { LiveStream } from "../live-stream.ts";
import { pageInTrash, putInTrash, takeFromTrash, type Deletion } from "../trash/trash-table.ts";
import { changeFrom, type ChangeRow } from "./change-row.ts";
import { PageError } from "./page-error.ts";
import { PageHistory, type MadeBy } from "./page-history.ts";
import { othersWrote, pageTakenBack } from "./page-undo.ts";
import { saveSteps } from "./save-steps.ts";

export interface PagesOptions {
  db: Database;
  hasProject: (id: string) => boolean;
  workspace: (id: string) => Workspace | undefined;
  now: () => number;
  /** When Loom last went back to a backup. Default: never. */
  restoredAt?: number | null;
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
  /** The ids of the Pages it links to, as JSON. */
  links_to: string;
  /** The entry of the Trash it went with; null for one that is there with its Project alone. */
  trashed_with: string | null;
}

type ListedRow = Omit<PageRow, "doc" | "format" | "version">;

const linkedIds = `(SELECT json_group_array(to_page ORDER BY to_page) FROM page_links
  WHERE from_page = pages.id) AS links_to`;
const listed = `id, project_id, workspace_id, parent_id, position, title, icon, created_at, updated_at,
  trashed_with, ${linkedIds}`;

const fromRow = (row: ListedRow): Page => ({
  id: row.id,
  projectId: row.project_id,
  workspaceId: row.workspace_id,
  parentId: row.parent_id,
  position: row.position,
  title: row.title,
  icon: row.icon,
  linksTo: JSON.parse(row.links_to) as string[],
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** Who hands a change in, and from which open copy. */
export interface ChangedBy extends MadeBy {
  client: string | null;
  /** The how manieth change of that copy it is, when it may be sent again. */
  nth?: number | undefined;
}

/** What to change: the text by steps on its newest version, or what is beside it. */
export type Edit =
  | { type: "steps"; steps: readonly Step[] }
  | { type: "title"; title: string }
  | { type: "icon"; icon: string | null }
  | { type: "moved"; to: MoveTarget };

/** A change as it was saved, and what the Page is after it. */
interface Saved {
  page: Page;
  doc: Node;
  version: number;
  change: PageChange;
  /** Whether the history lists other Versions with it. */
  startsVersion: boolean;
  /** Whether it links to other Pages than before. */
  relinked: boolean;
  /** Other Pages whose place it changed. */
  along: readonly Page[];
}

/** What was taken from an open copy, as its row keeps it (`page_copies`). */
interface CopyRow {
  page_id: string;
  taken: number;
  change_id: number | null;
  ended: number;
}

/** Makes one change inside the transaction of `#change`. */
type Changing = (pageId: string, edit: Edit, by: ChangedBy) => Saved;

/** A new Page: its place, on top of what is there, and what it says. */
type NewPage = PagePlace & {
  title?: string | undefined;
  icon?: string | null | undefined;
  doc?: Node | undefined;
};

/** The changes to Pages that are made together, by one author (`Pages.together`). */
export interface TogetherPages {
  create(page: NewPage): Page;
  write(pageId: string, steps: readonly Step[]): void;
  retitle(pageId: string, title: string): void;
  setIcon(pageId: string, icon: string | null): void;
  move(pageId: string, to: PageTarget): void;
  /**
   * Takes back what these turns changed in each Page, and nothing anyone else did:
   * its text and all it has beside it. Whether the Page is there at all is for
   * whoever asks (src/undo). Answers with what was left alone in each.
   */
  takeBack(turns: ReadonlyMap<string, ReadonlySet<string>>): Map<string, LeftAlone[]>;
}

/** What a turn did to a Page, as far as its changes are kept. */
export interface ChangedInTurn {
  pageId: string;
  /** Whether it made the Page. */
  made: boolean;
  /** When its first change was. */
  at: number;
}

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
  readonly #restoredAt: number | null;
  readonly #format: number;
  readonly #history: PageHistory;
  readonly #watched = new Map<string, Watched>();
  /** When each Page last changed, as the lists were told. */
  readonly #toldAt = new Map<string, number>();
  readonly #trashListeners = new Set<(page: Page) => void>();

  constructor(options: PagesOptions) {
    this.#db = options.db;
    this.#hasProject = options.hasProject;
    this.#workspace = options.workspace;
    this.#now = options.now;
    this.#restoredAt = options.restoredAt ?? null;
    const migrations = options.migrations ?? pageMigrations;
    this.#format = formatAfter(migrations);
    this.#history = new PageHistory(this.#db, migrations);
    this.live = new LiveList(() => this.list());
    if (this.#db.readOnly) return;
    this.#migrate(migrations);
    this.#history.keepFormat();
  }

  /** Every Page but those in the Trash, without its text, the oldest first. */
  list(): Page[] {
    return this.#rows(`NOT ${pageInTrash}`).map(fromRow);
  }

  /** What a Page says now. */
  read(pageId: string): Node {
    return this.#docOf(this.#row(pageId));
  }

  /** Those in the Trash too: they keep their place among the others. */
  #all(): Page[] {
    return this.#rows("true").map(fromRow);
  }

  /**
   * The Pages in the Trash by the entry they are in, the one that was deleted
   * itself before those inside it. Of a Project's, those that were deleted
   * before it are in entries of their own.
   */
  removed(): Map<string, Page[]> {
    const entries = Map.groupBy(
      this.#rows(pageInTrash),
      (row) => row.trashed_with ?? row.project_id,
    );
    return new Map(
      [...entries].map(([id, rows]) => [
        id,
        pagesFromTheTop(rows.map(fromRow)).map(({ page }) => page),
      ]),
    );
  }

  /** Calls `listener` with each Page that changes while it is in the Trash: its place, or its title. */
  onChangeInTrash(listener: (page: Page) => void): void {
    this.#trashListeners.add(listener);
  }

  #rows(where: string, ...params: string[]): ListedRow[] {
    return this.#db.all<ListedRow>(
      `SELECT ${listed} FROM pages WHERE ${where} ORDER BY created_at, rowid`,
      ...params,
    );
  }

  /** Makes a Page, on top of what is there. */
  create(page: NewPage, by: ChangedBy): Page {
    return this.#change((_change, _tx, make) => make(page, by).page);
  }

  /** Makes several changes, to one Page or many: all of them, or none when `work` throws. */
  together<T>(by: ChangedBy, work: (pages: TogetherPages) => T): T {
    return this.#change((change, _tx, make) =>
      work({
        create: (page) => make(page, by).page,
        write: (pageId, steps) => {
          if (steps.length > 0) change(pageId, { type: "steps", steps }, by);
        },
        retitle: (pageId, title) => void change(pageId, { type: "title", title }, by),
        setIcon: (pageId, icon) => void change(pageId, { type: "icon", icon }, by),
        move: (pageId, to) => void change(pageId, { type: "moved", to }, by),
        takeBack: (turns) => this.#takeBack(turns, (pageId, edit) => change(pageId, edit, by)),
      }),
    );
  }

  #takeBack(
    turns: ReadonlyMap<string, ReadonlySet<string>>,
    change: (pageId: string, edit: Edit) => void,
  ): Map<string, LeftAlone[]> {
    const left = new Map<string, LeftAlone[]>();
    const titles = new Map(this.#all().map((page) => [page.id, pageTitle(page)]));
    const nameOf = (id: string) => titles.get(id) ?? "Deleted Page";
    let moves: [pageId: string, move: Edit][] = [];
    for (const [pageId, ours] of turns) {
      const from = this.#firstChange(pageId, ours);
      if (from === undefined) continue;
      const back = pageTakenBack(
        this.#history.since(this.#readableRow(pageId), from, ours),
        nameOf,
      );
      for (const edit of back.edits) change(pageId, edit);
      if (back.move) moves.push([pageId, back.move]);
      left.set(pageId, back.left);
    }
    // One Page may have to leave another before that can go into it.
    for (let count = Infinity; moves.length < count;) {
      count = moves.length;
      moves = moves.filter(([pageId, move]) => {
        try {
          change(pageId, move);
          return false;
        } catch (error) {
          if (error instanceof PageError) return true;
          throw error;
        }
      });
    }
    for (const [pageId] of moves) left.get(pageId)!.push({ what: "place" });
    return left;
  }

  /** The first change to a Page that was made in one of these turns. */
  #firstChange(pageId: string, turns: ReadonlySet<string>): number | undefined {
    const row = this.#db.get<{ id: number | null }>(
      `SELECT min(id) AS id FROM page_changes
       WHERE page_id = ? AND turn IN (SELECT value FROM json_each(?))`,
      pageId,
      JSON.stringify([...turns]),
    );
    return row?.id ?? undefined;
  }

  /** The Pages a Session changed in a turn, but for those it only deleted, in its order. */
  changedInTurn(sessionId: string, turn: string): ChangedInTurn[] {
    return this.#db
      .all<{ page_id: string; at: number; made: number }>(
        `SELECT page_id, min(at) AS at, max(edit ->> 'type' = 'made') AS made FROM page_changes
         WHERE turn = ? AND author = 'session' AND author_id = ? GROUP BY page_id ORDER BY min(id)`,
        turn,
        sessionId,
      )
      .map(({ page_id: pageId, at, made }) => ({ pageId, at, made: made === 1 }));
  }

  /** The id of a Page's newest change. */
  newestChange(pageId: string): number {
    return this.#history.newestChange(pageId);
  }

  /** Whether anyone but these turns changed what a Page says, after its change `after`. */
  othersWrote(pageId: string, turns: ReadonlySet<string>, after = 0): boolean {
    return othersWrote(this.#history.since(this.#readableRow(pageId), after + 1, turns));
  }

  #make(
    tx: WriteTransaction,
    { title = "", icon = null, doc = readPage(emptyPage()), ...where }: NewPage,
    by: ChangedBy,
  ): Saved {
    const place = this.#placeOf(this.list(), { in: where });
    const at = this.#now();
    const page: Page = {
      ...place,
      position: positionOnTop(pagesIn(this.#all(), place)),
      id: randomUUID(),
      title,
      icon,
      linksTo: pagesLinkedIn(doc),
      createdAt: at,
      updatedAt: at,
    };
    const kept = doc.toJSON() as PageDoc;
    tx.run(
      `INSERT INTO pages (id, project_id, workspace_id, parent_id, position, title, icon, doc, format, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      page.id,
      page.projectId,
      page.workspaceId,
      page.parentId,
      page.position,
      title,
      icon,
      JSON.stringify(kept),
      this.#format,
      at,
      at,
    );
    const made = { type: "made", content: { title, icon, doc: kept } } as const;
    const after = this.#afterSave(tx, null, page, doc, made, by, at);
    const relinked = page.linksTo.length > 0;
    return { page, doc, version: 0, ...after, relinked, along: [] };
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
   * when others came first: they have to be made again on top of those. Nor when
   * `version` counts from before a restore.
   */
  write(
    {
      pageId,
      version,
      steps,
      restoredAt = this.#restoredAt,
    }: {
      pageId: string;
      version: number;
      steps: readonly unknown[];
      restoredAt?: number | null | undefined;
    },
    by: ChangedBy,
  ): { accepted: boolean } {
    return this.#change((change) => {
      const { version: newest } = this.#row(pageId);
      if (this.#takenBefore(by)) return { accepted: true };
      if (newest !== version || restoredAt !== this.#restoredAt) return { accepted: false };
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
    return this.#change((change) => {
      this.#row(pageId);
      const before = this.#takenBefore(by);
      return {
        changeId: before?.change_id ?? change(pageId, { type: "title", title }, by).change.id,
      };
    });
  }

  setIcon(pageId: string, icon: string | null, by: ChangedBy): Page {
    return this.#change((change) => {
      const row = this.#row(pageId);
      return this.#takenBefore(by) ? fromRow(row) : change(pageId, { type: "icon", icon }, by).page;
    });
  }

  /**
   * Ends an open copy: nothing more is taken from it. Answers how many of its
   * changes were.
   */
  endCopy(pageId: string, client: string): { taken: number } {
    this.#row(pageId);
    return this.#db.write((tx) => {
      tx.run(
        `INSERT INTO page_copies (client, page_id, taken, ended) VALUES (?, ?, 0, 1)
         ON CONFLICT (client) DO UPDATE SET ended = 1`,
        client,
        pageId,
      );
      return { taken: this.#copy(client)!.taken };
    });
  }

  #copy(client: string): CopyRow | undefined {
    return this.#db.get<CopyRow>("SELECT * FROM page_copies WHERE client = ?", client);
  }

  /** What was taken from this copy when this change of it is among that; throws once it has ended. */
  #takenBefore({ client, nth }: ChangedBy): CopyRow | undefined {
    const copy = client === null ? undefined : this.#copy(client);
    if (copy?.ended) {
      throw new PageError("conflict", "What this window had was carried on by another one.");
    }
    return copy && nth !== undefined && nth <= copy.taken ? copy : undefined;
  }

  /** Moves a Page, with everything inside it. */
  move(pageId: string, to: PageTarget, by: ChangedBy): Page {
    return this.#change((change) => change(pageId, { type: "moved", to }, by).page);
  }

  /**
   * Puts Pages into the Trash, all or none, each with everything inside it.
   * Answers with those that are entries there now, without the ones that went
   * along with another; `tell` tells the lists.
   */
  remove(pageIds: readonly string[], deletion: Deletion): { entries: string[]; tell: () => void } {
    for (const id of pageIds) this.#refuseInTrash(this.#row(id));
    const there = this.list();
    const entries = there
      .filter((page) => pageIds.includes(page.id))
      .filter((page) => !pagesAbove(there, page).some(({ id }) => pageIds.includes(id)))
      .map(({ id }) => id);
    const gone: string[] = [];
    this.#db.write((tx) => {
      for (const entry of entries) {
        putInTrash(tx, { kind: "page", id: entry }, deletion);
        for (const id of [entry, ...pagesUnder(there, entry).map((page) => page.id)]) {
          tx.run("UPDATE pages SET trashed_with = ? WHERE id = ?", entry, id);
          gone.push(id);
        }
      }
    });
    const tell = () => {
      for (const id of gone) this.live.removed(id);
    };
    return { entries, tell };
  }

  /**
   * Takes a Page out of the Trash, with all that went with it, to where it was;
   * directly into its Project when the Page it was in is gone, or is in the
   * Trash itself. Its Project has to be there.
   */
  restoreFromTrash(pageId: string, by: ChangedBy): Page {
    const back = this.removed().get(pageId) ?? [];
    this.#change((change, tx) => {
      tx.run("UPDATE pages SET trashed_with = NULL WHERE trashed_with = ?", pageId);
      takeFromTrash(tx, pageId);
      const { project_id: projectId, parent_id: parentId } = this.#row(pageId);
      if (parentId === null || this.list().some(({ id }) => id === parentId)) return;
      change(pageId, { type: "moved", to: { in: directlyIn(projectId) } }, by);
    });
    this.#db.afterWrite(() => {
      for (const { id } of back) this.#tellLists(fromRow(this.#row(id)));
    });
    return fromRow(this.#row(pageId));
  }

  /** Tells the lists that a Project's Pages went into the Trash with it. */
  projectRemoved(projectId: string): void {
    for (const { id } of this.removed().get(projectId) ?? []) this.live.removed(id);
  }

  /** Tells the lists that a Project's Pages came out of the Trash with it. */
  projectRestored(projectId: string): void {
    for (const page of this.list()) if (page.projectId === projectId) this.#tellLists(page);
  }

  /**
   * Deletes a Page in the Trash for good, with all that went with it and every
   * change kept of them. One deleted before it, from inside it, stays in the
   * Trash, and its place is directly in the Project now. Call what this returns
   * once the transaction has worked.
   */
  forget(tx: WriteTransaction, pageId: string): () => void {
    const left = this.#rows(
      `trashed_with != ? AND parent_id IN (SELECT id FROM pages WHERE trashed_with = ?)`,
      pageId,
      pageId,
    );
    const moved = left.flatMap(({ id, project_id: projectId }) => {
      return this.#putInPlace(tx, id, { in: directlyIn(projectId) });
    });
    tx.run("DELETE FROM pages WHERE trashed_with = ?", pageId);
    takeFromTrash(tx, pageId);
    return () => {
      for (const { id } of moved) {
        // It may have been deleted for good in the same step.
        for (const row of this.#rows("id = ?", id)) this.#tellLists(fromRow(row));
      }
    };
  }

  /** Deletes for good every Page of a Project in the Trash, those deleted before it among them. */
  forgetProject(tx: WriteTransaction, projectId: string): void {
    tx.run("UPDATE pages SET trashed_with = NULL WHERE project_id = ?", projectId);
    tx.run(
      "DELETE FROM trash WHERE kind = 'page' AND id IN (SELECT id FROM pages WHERE project_id = ?)",
      projectId,
    );
    // Together, since those inside others refer to them.
    tx.run("DELETE FROM pages WHERE project_id = ?", projectId);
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

  /**
   * Makes the Page say what a Version said, as a new Version, by the smallest
   * changes. It stays where it is, and so does what is inside it.
   */
  restore(pageId: string, versionId: number, by: ChangedBy): { restored: boolean } {
    return this.#change((change) => {
      const row = this.#readableRow(pageId);
      this.#refuseInTrash(row);
      const { at, content } = this.#history.open(row, versionId);
      const steps = stepsBetween(this.#docOf(row), readPage(content.doc));
      const made: ChangedBy = { ...by, turn: randomUUID(), reason: { type: "restored", at } };
      if (steps.length > 0) change(pageId, { type: "steps", steps }, made);
      const retitled = content.title !== row.title;
      if (retitled) change(pageId, { type: "title", title: content.title }, made);
      const icon = content.icon ?? null;
      const otherIcon = icon !== row.icon;
      if (otherIcon) change(pageId, { type: "icon", icon }, made);
      return { restored: retitled || otherIcon || steps.length > 0 };
    });
  }

  /** Lets go of what the history no longer keeps. */
  thinOutHistory(): void {
    if (!this.#db.readOnly) this.#history.thinOut(this.#now());
  }

  /**
   * The changes to the text since `version`, or null when they aren't all kept, or
   * when that counts from before a restore.
   */
  changesSince(
    pageId: string,
    version: number,
    restoredAt = this.#restoredAt,
  ): PageChange[] | null {
    const { version: newest } = this.#row(pageId);
    if (restoredAt !== this.#restoredAt) return null;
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
  #change<T>(
    work: (
      change: Changing,
      tx: WriteTransaction,
      make: (page: NewPage, by: ChangedBy) => Saved,
    ) => T,
  ): T {
    const made: Saved[] = [];
    const keep = (saved: Saved) => {
      made.push(saved);
      return saved;
    };
    const result = this.#db.write((tx) =>
      work(
        (pageId, edit, by) => keep(this.#save(tx, pageId, edit, by)),
        tx,
        (page, by) => keep(this.#make(tx, page, by)),
      ),
    );
    this.#db.afterWrite(() => {
      for (const saved of made) this.#tell(saved);
    });
    return result;
  }

  #tell({ page, doc, version, change, startsVersion, relinked, along }: Saved): void {
    const watched = this.#watched.get(page.id);
    if (watched) {
      if (watched.stream.subscriberCount > 0) watched.doc = { version, node: doc };
      watched.stream.publish(change);
    }
    const told = this.#toldAt.get(page.id) ?? 0;
    const isLate = page.updatedAt - told >= listEveryMs;
    if (startsVersion || relinked || change.edit.type !== "steps" || isLate) {
      this.#tellLists(page);
    }
    for (const each of along) this.#tellLists(each);
  }

  #save(tx: WriteTransaction, pageId: string, edit: Edit, by: ChangedBy): Saved {
    const row = this.#row(pageId);
    // A window that had it open may still send what was typed or picked there.
    const stillTaken = edit.type !== "moved" && (edit.type !== "icon" || by.client !== null);
    if (by.by.kind !== "person" || !stillTaken) this.#refuseInTrash(row);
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
    const before = fromRow(row);
    const linksTo = edit.type === "steps" ? pagesLinkedIn(doc) : before.linksTo;
    const relinked = linksTo.join() !== before.linksTo.join();
    const page: Page = { ...before, title, icon, linksTo, updatedAt: this.#now() };
    tx.run(
      "UPDATE pages SET title = ?, icon = ?, doc = ?, version = ?, updated_at = ? WHERE id = ?",
      title,
      icon,
      JSON.stringify(doc.toJSON()),
      version,
      page.updatedAt,
      pageId,
    );
    const after = this.#afterSave(tx, row, page, doc, kept, by, page.updatedAt);
    return { page, doc, version, ...after, relinked, along: [] };
  }

  /** A Page's new place, and that of all in it. What it says stays, so its `updatedAt` does. */
  #saveMove(tx: WriteTransaction, row: PageRow, to: MoveTarget, by: ChangedBy): Saved {
    this.#placeOf(this.list(), to);
    const [page, ...along] = this.#putInPlace(tx, row.id, to) as [Page, ...Page[]];
    const doc = this.#docOf(row);
    const kept: PageEdit = { type: "moved", to: spotOf(page), before: spotOf(fromRow(row)) };
    const after = this.#afterSave(tx, row, page, doc, kept, by, this.#now());
    return { page, doc, version: row.version, ...after, relinked: false, along };
  }

  /**
   * Keeps what a move changes, the Page itself first. One deleted from inside
   * it goes along.
   */
  #putInPlace(tx: WriteTransaction, pageId: string, to: MoveTarget): Page[] {
    const moved = movePage(this.#all(), pageId, to);
    if (moved === "not-found") throw new PageError("not-found", `There's no Page ${pageId}`);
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
    return moved;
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
    { by, client, nth, turn, reason }: ChangedBy,
    at: number,
  ): Pick<Saved, "change" | "startsVersion"> {
    const change = { at, by, client, edit };
    for (const step of saveSteps) step(tx, { page, doc, format: this.#format, change, turn });
    // A Version is what a Page says, and a move changes nothing of that.
    const startsVersion =
      edit.type !== "moved" &&
      this.#history.took(tx, page.id, before, {
        by,
        at,
        edit,
        ...(turn === undefined ? {} : { turn }),
        ...(reason === undefined ? {} : { reason }),
      });
    const id = this.#history.newestChange(page.id);
    if (client !== null && nth !== undefined) {
      tx.run(
        `INSERT INTO page_copies (client, page_id, taken, change_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (client) DO UPDATE SET taken = excluded.taken, change_id = excluded.change_id`,
        client,
        page.id,
        nth,
        id,
      );
    }
    return { change: { id, ...change }, startsVersion };
  }

  #tellLists(page: Page): void {
    this.#toldAt.set(page.id, page.updatedAt);
    if (!this.#isInTrash(page.id)) return this.live.upserted(page);
    for (const listener of this.#trashListeners) listener(page);
  }

  #isInTrash(pageId: string): boolean {
    return !!this.#db.get(`SELECT 1 FROM pages WHERE id = ? AND ${pageInTrash}`, pageId);
  }

  #refuseInTrash({ id }: Pick<PageRow, "id">): void {
    if (!this.#isInTrash(id)) return;
    throw new PageError("conflict", "This Page is in the Trash. Restore it first.");
  }

  #row(pageId: string): PageRow {
    const row = this.#db.get<PageRow>(`SELECT *, ${linkedIds} FROM pages WHERE id = ?`, pageId);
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
      restoredAt: this.#restoredAt,
    };
  }

  /** The place a Page would go to, which has to be there and to take Pages. */
  #placeOf(pages: readonly Page[], to: MoveTarget): PagePlace {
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
