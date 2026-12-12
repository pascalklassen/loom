// Workbench layouts on the server (plan step 8.3, docs/decisions/frontend-state.md):
// one row per Workspace, replaced whole on each save. The workbench saves
// debounced and reads a layout when it opens a Workspace, so no stream is needed.
// Named layouts are rows of their own, keyed by name, for any Workspace.

import { workbenchLayout, type NamedLayout, type WorkbenchLayout } from "@loom/contract";
import type { Database } from "../db/database.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";

export interface LayoutsOptions {
  db: Database;
  /** Whether a Workspace exists, ended or not. */
  hasWorkspace: (id: string) => boolean;
  now?: () => number;
}

export class Layouts {
  readonly #db: Database;
  readonly #hasWorkspace: (id: string) => boolean;
  readonly #now: () => number;

  constructor(options: LayoutsOptions) {
    this.#db = options.db;
    this.#hasWorkspace = options.hasWorkspace;
    this.#now = options.now ?? Date.now;
  }

  /** The stored layout; null when none is stored, or when this build can't read it. */
  get(workspaceId: string): WorkbenchLayout | null {
    this.#requireWorkspace(workspaceId);
    const row = this.#db.get<{ layout: string }>(
      "SELECT layout FROM workspace_layouts WHERE workspace_id = ?",
      workspaceId,
    );
    return row ? readable(row.layout) : null;
  }

  save(workspaceId: string, layout: WorkbenchLayout): void {
    this.#requireWorkspace(workspaceId);
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO workspace_layouts (workspace_id, layout, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (workspace_id) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at`,
        workspaceId,
        JSON.stringify(layout),
        this.#now(),
      ),
    );
  }

  /** The named layouts, by name; one this build can't read is left out. */
  listNamed(): NamedLayout[] {
    const rows = this.#db.all<{ name: string; layout: string; saved_at: number }>(
      "SELECT name, layout, saved_at FROM named_layouts ORDER BY name",
    );
    return rows.flatMap(({ name, layout, saved_at }) => {
      const read = readable(layout);
      return read ? [{ name, layout: read, savedAt: saved_at }] : [];
    });
  }

  /** Saves `layout` as `name`, replacing a layout of that name. */
  saveNamed(name: string, layout: WorkbenchLayout): void {
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO named_layouts (name, layout, saved_at) VALUES (?, ?, ?)
         ON CONFLICT (name) DO UPDATE SET layout = excluded.layout, saved_at = excluded.saved_at`,
        name,
        JSON.stringify(layout),
        this.#now(),
      ),
    );
  }

  /** Deletes the named layout; false when there is none of that name. */
  deleteNamed(name: string): boolean {
    return this.#db.write(
      (tx) =>
        tx.get<{ name: string }>(
          "DELETE FROM named_layouts WHERE name = ? RETURNING name",
          name,
        ) !== undefined,
    );
  }

  #requireWorkspace(id: string): void {
    if (!this.#hasWorkspace(id))
      throw new WorkspaceError("not-found", `There's no Workspace ${id}`);
  }
}

/** A stored layout, or null when this build can't read it. */
function readable(json: string): WorkbenchLayout | null {
  try {
    const parsed = workbenchLayout.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
