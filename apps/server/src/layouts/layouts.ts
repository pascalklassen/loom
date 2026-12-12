// Workbench layouts on the server (plan step 8.3, docs/decisions/frontend-state.md):
// one row per Workspace, replaced whole on each save. The workbench saves
// debounced and reads a layout when it opens a Workspace, so no stream is needed.

import { workbenchLayout, type WorkbenchLayout } from "@loom/contract";
import type { Database } from "../db/database.ts";
import { WorkspaceError } from "../workspaces/workspaces.ts";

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
    if (!row) return null;
    try {
      const parsed = workbenchLayout.safeParse(JSON.parse(row.layout));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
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

  #requireWorkspace(id: string): void {
    if (!this.#hasWorkspace(id))
      throw new WorkspaceError("not-found", `There's no workspace ${id}`);
  }
}
