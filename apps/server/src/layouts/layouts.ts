// Workbench layouts on the server: one row per Workspace and one per Project's
// own code, replaced whole on each save. The workbench saves debounced and
// reads a layout when it opens a checkout, so no stream is needed.

import { workbenchLayout, type CheckoutRef, type WorkbenchLayout } from "@loom/contract";
import { t } from "@loom/language";
import type { Database, WriteTransaction } from "../db/database.ts";
import { WorkspaceError } from "../workspaces/workspace-error.ts";

export interface LayoutsOptions {
  db: Database;
  /** Whether a Workspace exists, ended or not. */
  hasWorkspace: (id: string) => boolean;
  hasProject: (id: string) => boolean;
  now?: () => number;
}

export class Layouts {
  readonly #db: Database;
  readonly #hasWorkspace: (id: string) => boolean;
  readonly #hasProject: (id: string) => boolean;
  readonly #now: () => number;

  constructor(options: LayoutsOptions) {
    this.#db = options.db;
    this.#hasWorkspace = options.hasWorkspace;
    this.#hasProject = options.hasProject;
    this.#now = options.now ?? Date.now;
  }

  /** The stored layout; null when none is stored, or when this build can't read it. */
  get(checkout: CheckoutRef): WorkbenchLayout | null {
    const { table, key, id } = this.#placeOf(checkout);
    const row = this.#db.get<{ layout: string }>(
      `SELECT layout FROM ${table} WHERE ${key} = ?`,
      id,
    );
    return row ? readable(row.layout) : null;
  }

  save(checkout: CheckoutRef, layout: WorkbenchLayout): void {
    const { table, key, id } = this.#placeOf(checkout);
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO ${table} (${key}, layout, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (${key}) DO UPDATE SET layout = excluded.layout, updated_at = excluded.updated_at`,
        id,
        JSON.stringify(layout),
        this.#now(),
      ),
    );
  }

  /** Deletes the layouts of a Project and of its Workspaces, while those still have rows. */
  forgetProject(tx: WriteTransaction, projectId: string): void {
    tx.run("DELETE FROM project_layouts WHERE project_id = ?", projectId);
    tx.run(
      "DELETE FROM workspace_layouts WHERE workspace_id IN (SELECT id FROM workspaces WHERE project_id = ?)",
      projectId,
    );
  }

  /** The table a checkout's layout is in, and its row; refuses an unknown checkout. */
  #placeOf(checkout: CheckoutRef) {
    if ("workspaceId" in checkout) {
      const id = checkout.workspaceId;
      if (!this.#hasWorkspace(id)) {
        throw new WorkspaceError("not-found", () => t("refused.workspaces.none", { id }));
      }
      return { table: "workspace_layouts", key: "workspace_id", id } as const;
    }
    const id = checkout.projectId;
    if (!this.#hasProject(id))
      throw new WorkspaceError("not-found", () => t("refused.projects.none", { id }));
    return { table: "project_layouts", key: "project_id", id } as const;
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
