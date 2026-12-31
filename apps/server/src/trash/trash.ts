// The Trash: what was deleted, by whom and when, until the person restores it
// or deletes it for good. Nothing leaves it on its own
// (docs/adr/0008-pages-live-in-looms-database.md). What is in it keeps its rows
// where they were, and Pages and Projects say themselves what is in the Trash;
// this deletes, restores and forgets across them, and lists the entries. A Property
// goes there and comes back by a change to its Database's setup, as any of those, so
// that Undo and history have it too; here that is heard of (`onChanged`).

import { randomUUID } from "node:crypto";
import type { PageAuthor, Project, Restored, TrashEntry } from "@loom/contract";
import { t } from "@loom/language";
import { propertiesInTrash } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import type { Layouts } from "../layouts/layouts.ts";
import { LiveList } from "../live-list.ts";
import { authorOf, type AuthorColumns } from "../pages/author-columns.ts";
import { comesOrGoes, type ChangedBy, type PageChanged, type Pages } from "../pages/pages.ts";
import type { Projects } from "../projects/projects.ts";
import type { Workspaces } from "../workspaces/workspaces.ts";
import type { Deletion } from "./trash-table.ts";
import { SpokenError } from "../settings/spoken-error.ts";

/** A request the server refuses, with a message fit to show the person. */
export class TrashError extends SpokenError {
  readonly reason = "not-found";

  constructor(say: () => string) {
    super(say);
    this.name = "TrashError";
  }
}

export interface TrashOptions {
  db: Database;
  projects: Projects;
  pages: Pages;
  workspaces: Pick<Workspaces, "stopIn" | "forgetProject">;
  layouts: Pick<Layouts, "forgetProject">;
  now: () => number;
}

interface EntryRow extends AuthorColumns {
  id: string;
  kind: TrashEntry["kind"];
  at: number;
}

/** So many rows of one Database that an Undo takes away each have an entry of their own. */
const mostAlone = 20;

/** Rows are let go of before their Database, which others in the Trash would outlive. */
const rowsFirst = (a: TrashEntry, b: TrashEntry) =>
  Number(b.kind === "rows") - Number(a.kind === "rows");

export class Trash {
  readonly live: LiveList<TrashEntry>;
  readonly #options: TrashOptions;
  /** The Pages in it that changed, until the lists are told. */
  readonly #changedInIt = new Set<string>();

  constructor(options: TrashOptions) {
    this.#options = options;
    this.live = new LiveList(() => this.list());
    options.pages.onChangeInTrash(({ id }) => {
      this.#changedInIt.add(id);
      if (this.#changedInIt.size === 1) queueMicrotask(() => this.#tellChanged());
    });
    options.pages.onChanged((changed) => this.#followProperties(changed));
  }

  /** The entries whose Pages one act changed, each once however many they are. */
  #tellChanged(): void {
    const changed = new Set(this.#changedInIt);
    this.#changedInIt.clear();
    if (!this.#options.db.isOpen) return;
    for (const entry of this.list()) {
      if (entry.pages.some(({ id }) => changed.has(id))) this.live.upserted(entry);
    }
  }

  /** Hears which Properties came here, and which left. */
  #followProperties(changed: readonly PageChanged[]): void {
    const ids = new Set(changed.flatMap(({ edit }) => (comesOrGoes(edit) ? [edit.id] : [])));
    if (ids.size === 0) return;
    const now = new Map(this.list().map((entry) => [entry.id, entry]));
    for (const id of ids) {
      const entry = now.get(id);
      if (entry) this.live.upserted(entry);
      else this.live.removed(id);
    }
  }

  /** Every entry with what is in it, the newest first. */
  list(): TrashEntry[] {
    const { db, projects, pages } = this.#options;
    const held = pages.removed();
    const removed = new Map(projects.removed().map((project) => [project.id, project]));
    const properties = propertiesInTrash(db);
    return db
      .all<EntryRow>("SELECT * FROM trash ORDER BY at DESC, rowid DESC")
      .map((row): TrashEntry => {
        const { id, kind, at } = row;
        const entry = { id, at, by: authorOf(row), pages: held.get(id) ?? [] };
        if (kind === "rows") {
          const inside = new Set(entry.pages.map((page) => page.id));
          const rows = entry.pages.filter(({ parentId }) => !inside.has(parentId!));
          return { kind, ...entry, databaseId: rows[0]!.parentId!, rows: rows.length };
        }
        if (kind === "property") {
          const { databaseId, values, ...property } = properties.get(id)!;
          return { kind, ...entry, property, databaseId, values };
        }
        return kind === "page" ? { kind, ...entry } : { kind, ...entry, project: removed.get(id)! };
      });
  }

  removePage(pageId: string, by: PageAuthor): void {
    this.removePages([pageId], { by });
  }

  /** Deletes several Pages, all or none. One inside another of them goes along with that. */
  removePages(pageIds: readonly string[], deletion: Omit<Deletion, "at">): void {
    const { db, pages, now } = this.#options;
    const { entries, tell } = pages.remove(pageIds, { ...deletion, at: now() });
    db.afterWrite(() => {
      this.#added(entries);
      tell();
    });
  }

  /**
   * The same for what goes together, as by an Undo or by hand from a View, where many rows
   * of one Database are one entry: thousands of entries would bury all others. Answers
   * with the entries.
   */
  removeMany(pageIds: readonly string[], deletion: Omit<Deletion, "at">): string[] {
    const { db, pages, now } = this.#options;
    const asked = new Set(pageIds);
    const there = new Map(pages.list().map((page) => [page.id, page]));
    const rows = Map.groupBy(
      [...there.values()].filter(({ id }) => asked.has(id)),
      ({ parentId }) => (parentId === null || asked.has(parentId) ? null : parentId),
    );
    const many = [...rows].filter(
      ([home, all]) => home !== null && all.length > mostAlone && there.get(home)?.database,
    );
    const together = new Set(many.flatMap(([, all]) => all.map(({ id }) => id)));
    return db.write(() => {
      const removed = many.map(([, all]) =>
        pages.remove(
          all.map(({ id }) => id),
          { ...deletion, at: now() },
          { asRows: randomUUID() },
        ),
      );
      const goesAlong = (id: string | null): boolean =>
        id !== null && (together.has(id) || goesAlong(there.get(id)?.parentId ?? null));
      const others = pageIds.filter((id) => !goesAlong(id));
      if (others.length > 0) removed.push(pages.remove(others, { ...deletion, at: now() }));
      const entries = removed.flatMap((each) => each.entries);
      db.afterWrite(() => {
        this.#added(entries);
        for (const { tell } of removed) tell();
      });
      return entries;
    });
  }

  /** The entry a Page is in, and the turn it was deleted in; undefined when it isn't in the Trash. */
  entryOf(pageId: string): { id: string; turn: string | null } | undefined {
    return this.#options.db.get(
      `SELECT trash.id, trash.turn FROM pages
       JOIN trash ON trash.id = coalesce(pages.trashed_with, pages.project_id) WHERE pages.id = ?`,
      pageId,
    );
  }

  /** The Pages a turn deleted, and those that went along, as long as they are here. */
  deletedInTurn(sessionId: string, turn: string): { at: number; pageIds: string[] }[] {
    const entries = this.#options.db.all<{ id: string; at: number }>(
      `SELECT id, at FROM trash
       WHERE kind IN ('page', 'rows') AND turn = ? AND author = 'session' AND author_id = ?`,
      turn,
      sessionId,
    );
    const held = this.#options.pages.removed();
    return entries.map(({ id, at }) => ({ at, pageIds: held.get(id)!.map((page) => page.id) }));
  }

  removeProject(projectId: string, by: PageAuthor): void {
    const { projects, pages, now } = this.#options;
    const tell = projects.remove(projectId, { by, at: now() });
    this.#added([projectId]);
    tell();
    pages.projectRemoved(projectId);
  }

  /** Puts something back where it was. What it was in comes back first when that was deleted too. */
  restore(id: string, by: ChangedBy): Restored {
    const entries = this.list();
    const entry = entries.find((each) => each.id === id);
    if (!entry) throw new TrashError(() => t("refused.others.notInTrash"));
    if (entry.kind === "property") return this.#restoreProperty(entry, by);
    if (entry.kind === "project") {
      return { page: null, project: this.#restoreProject(id), property: null, rows: null };
    }
    if (entry.kind === "rows") return this.#restoreRows(entry, by);
    const { projectId } = entry.pages[0]!;
    const project = entries.some((each) => each.id === projectId)
      ? this.#restoreProject(projectId)
      : null;
    const { db, pages } = this.#options;
    const page = pages.restoreFromTrash(id, by);
    db.afterWrite(() => this.live.removed(id));
    return { page, project, property: null, rows: null };
  }

  #restoreRows(
    { id, databaseId, rows: count }: Extract<TrashEntry, { kind: "rows" }>,
    by: ChangedBy,
  ): Restored {
    const { db, pages } = this.#options;
    return db.write(() => {
      const holder = this.entryOf(databaseId);
      const { page, project } = holder
        ? this.restore(holder.id, by)
        : { page: null, project: null };
      pages.restoreRows(id, by);
      db.afterWrite(() => this.live.removed(id));
      return { page, project, property: null, rows: { databaseId, count } };
    });
  }

  /** Puts Pages back that are entries of their own, all or none. */
  restorePages(pageIds: readonly string[], by: ChangedBy): void {
    const { db, pages } = this.#options;
    db.write(() => {
      for (const id of pageIds) pages.restoreFromTrash(id, by);
    });
    db.afterWrite(() => {
      for (const id of pageIds) this.live.removed(id);
    });
  }

  #restoreProperty(
    { id, databaseId }: Extract<TrashEntry, { kind: "property" }>,
    by: ChangedBy,
  ): Restored {
    const { db, pages } = this.#options;
    return db.write(() => {
      const holder = this.entryOf(databaseId);
      const { page, project } = holder
        ? this.restore(holder.id, by)
        : { page: null, project: null };
      return pages.together(by, (together) => {
        together.setUp(databaseId, {
          type: "setup",
          of: "property",
          id,
          field: "deleted",
          to: false,
        });
        const { name } = together.setup(databaseId).properties.find((each) => each.id === id)!;
        const property = { id, name, databaseId, changes: together.changes() };
        return { page, project, property, rows: null };
      });
    });
  }

  #restoreProject(id: string): Project {
    const { projects, pages } = this.#options;
    const project = projects.restore(id);
    pages.projectRestored(id);
    this.live.removed(id);
    return project;
  }

  /**
   * Deletes these for good, all or none, and returns every entry that went: with
   * a Project also those of its Pages that were deleted before it.
   */
  async deleteForGood(ids: readonly string[]): Promise<string[]> {
    const { db, projects, pages, workspaces, layouts } = this.#options;
    const gone = new Set(ids);
    // Rows that went as one have no place but their Database.
    const lost = new Set(
      this.list().flatMap((each) =>
        each.kind === "page" && gone.has(each.id) ? each.pages.map(({ id }) => id) : [],
      ),
    );
    const asked = (entry: TrashEntry) =>
      gone.has(entry.id) || (entry.kind === "rows" && lost.has(entry.databaseId));
    for (const entry of this.list().filter(asked)) {
      if (entry.kind === "project") await workspaces.stopIn(entry.id);
    }
    // Something may have been restored meanwhile.
    const before = this.list();
    const after = db.write((tx) =>
      before
        .filter(asked)
        .toSorted(rowsFirst)
        .map((entry) => {
          if (entry.kind === "page" || entry.kind === "rows") return pages.forget(tx, entry.id);
          if (entry.kind === "property") return pages.forgetProperty(tx, entry);
          const pagesForgotten = pages.forgetProject(tx, entry.id);
          layouts.forgetProject(tx, entry.id);
          const workForgotten = workspaces.forgetProject(tx, entry.id);
          projects.forget(tx, entry.id);
          return () => {
            workForgotten();
            pagesForgotten();
          };
        }),
    );
    for (const tell of after) tell();
    const left = new Set(this.list().map(({ id }) => id));
    const went = before.flatMap(({ id }) => (left.has(id) ? [] : [id]));
    for (const id of went) this.live.removed(id);
    return went;
  }

  /** Told before the other lists hear that it left them, so no window finds it nowhere. */
  #added(ids: readonly string[]): void {
    for (const entry of this.list()) if (ids.includes(entry.id)) this.live.upserted(entry);
  }
}
