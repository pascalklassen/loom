// The Trash: what was deleted, by whom and when, until the person restores it
// or deletes it for good. Nothing leaves it on its own
// (docs/adr/0008-pages-live-in-looms-database.md). What is in it keeps its rows
// where they were, and Pages and Projects say themselves what is in the Trash;
// this deletes, restores and forgets across them, and lists the entries.

import type { PageAuthor, Project, Restored, TrashEntry } from "@loom/contract";
import type { Database } from "../db/database.ts";
import type { Layouts } from "../layouts/layouts.ts";
import { LiveList } from "../live-list.ts";
import { authorOf, type AuthorColumns } from "../pages/author-columns.ts";
import type { ChangedBy, Pages } from "../pages/pages.ts";
import type { Projects } from "../projects/projects.ts";
import type { Workspaces } from "../workspaces/workspaces.ts";
import type { Deletion } from "./trash-table.ts";

/** A request the server refuses, with a message fit to show the person. */
export class TrashError extends Error {
  readonly reason = "not-found";

  constructor(message: string) {
    super(message);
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

export class Trash {
  readonly live: LiveList<TrashEntry>;
  readonly #options: TrashOptions;

  constructor(options: TrashOptions) {
    this.#options = options;
    this.live = new LiveList(() => this.list());
    options.pages.onChangeInTrash(({ id }) => {
      const entry = this.list().find(({ pages }) => pages.some((page) => page.id === id));
      if (entry) this.live.upserted(entry);
    });
  }

  /** Every entry with what is in it, the newest first. */
  list(): TrashEntry[] {
    const { db, projects, pages } = this.#options;
    const held = pages.removed();
    const removed = new Map(projects.removed().map((project) => [project.id, project]));
    return db
      .all<EntryRow>("SELECT * FROM trash ORDER BY at DESC, rowid DESC")
      .map((row): TrashEntry => {
        const { id, kind, at } = row;
        const entry = { id, at, by: authorOf(row), pages: held.get(id) ?? [] };
        return kind === "page" ? { kind, ...entry } : { kind, ...entry, project: removed.get(id)! };
      });
  }

  removePage(pageId: string, by: PageAuthor): void {
    this.removePages([pageId], { by });
  }

  /** Deletes several Pages, all or none. One inside another of them goes along with that. */
  removePages(pageIds: readonly string[], deletion: Omit<Deletion, "at">): void {
    const { pages, now } = this.#options;
    const { entries, tell } = pages.remove(pageIds, { ...deletion, at: now() });
    for (const id of entries) this.#added(id);
    tell();
  }

  removeProject(projectId: string, by: PageAuthor): void {
    const { projects, pages, now } = this.#options;
    const tell = projects.remove(projectId, { by, at: now() });
    this.#added(projectId);
    tell();
    pages.projectRemoved(projectId);
  }

  /** Puts something back where it was. A Page's Project that was deleted too comes back first. */
  restore(id: string, by: ChangedBy): Restored {
    const entries = this.list();
    const entry = entries.find((each) => each.id === id);
    if (!entry) throw new TrashError("That isn't in the Trash any more.");
    if (entry.kind === "project") return { page: null, project: this.#restoreProject(id) };
    const { projectId } = entry.pages[0]!;
    const project = entries.some((each) => each.id === projectId)
      ? this.#restoreProject(projectId)
      : null;
    const page = this.#options.pages.restoreFromTrash(id, by);
    this.live.removed(id);
    return { page, project };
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
    const asked = (entry: TrashEntry) => ids.includes(entry.id);
    for (const entry of this.list().filter(asked)) {
      if (entry.kind === "project") await workspaces.stopIn(entry.id);
    }
    // Something may have been restored meanwhile.
    const before = this.list();
    const after = db.write((tx) =>
      before.filter(asked).map((entry) => {
        if (entry.kind === "page") return pages.forget(tx, entry.id);
        pages.forgetProject(tx, entry.id);
        layouts.forgetProject(tx, entry.id);
        const workForgotten = workspaces.forgetProject(tx, entry.id);
        projects.forget(tx, entry.id);
        return workForgotten;
      }),
    );
    for (const tell of after) tell();
    const left = new Set(this.list().map(({ id }) => id));
    const gone = before.flatMap(({ id }) => (left.has(id) ? [] : [id]));
    for (const id of gone) this.live.removed(id);
    return gone;
  }

  /** Told before the other lists hear that it left them, so no window finds it nowhere. */
  #added(id: string): void {
    this.live.upserted(this.list().find((entry) => entry.id === id)!);
  }
}
