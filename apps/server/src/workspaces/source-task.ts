// The Task a Workspace is started from. Loom moves its status along: to the first one
// under In progress as the Workspace starts, to the first one under Done as it lands, and
// back when it ends without landing (docs/adr/0002-new-workspace-from-a-source.md).
//
// Whoever calls does so in the transaction that changes the Workspace itself, so that a
// stop in between leaves both or neither. A Page that has no status by then, because it
// is no Task, is in the Trash or has moved elsewhere, stays as it is.

import type { Option, Property, StatusPart, StoredValue } from "@loom/contract";
import { t } from "@loom/language";
import { optionOf, optionsOf, settled, statusOf } from "@loom/databases";
import { setupOf, valueOf } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import type { Pages } from "../pages/pages.ts";
import { forThePerson } from "../settings/for-the-person.ts";

/** What Loom did to a Task as its Workspace started: all that is needed to put it back. */
export interface Moved {
  property: string;
  /** The status it had. */
  before: StoredValue | null;
  /** The one Loom set. */
  to: string;
  /** Loom's change of it: any that comes later is someone else's. */
  change: number;
}

export class SourceTasks {
  readonly #db: Database;
  readonly #pages: Pages;

  constructor({ db, pages }: { db: Database; pages: Pages }) {
    this.#db = db;
    this.#pages = pages;
  }

  /** Moves the Task of a Workspace that starts. Null when there is nothing to put back. */
  started(pageId: string, workspaceId: string): Moved | null {
    return this.#moveTo("doing", pageId, workspaceId);
  }

  /** Moves the Task of a Workspace that landed. */
  landed(pageId: string, workspaceId: string): void {
    this.#moveTo("done", pageId, workspaceId);
  }

  /**
   * Puts back the Task of a Workspace that ended without landing, unless anyone gave it a
   * status since, be it the same one. In place of an earlier one that was deleted
   * meanwhile it gets what any Task got that had it.
   */
  putBack(pageId: string, workspaceId: string, moved: Moved): void {
    const status = this.#statusOf(pageId);
    if (status?.property.id !== moved.property || status.held !== moved.to) return;
    if (this.#pages.wasGivenSince(pageId, moved.property, moved.change)) return;
    const before = optionOf(status.property, settled(status.property, moved.before));
    if (!before || before.id === status.held) return;
    const what = forThePerson(this.#db, () =>
      t("server.history.movedBack", { status: before.name }),
    );
    this.#give(pageId, status.property, before, what, workspaceId);
  }

  #moveTo(part: StatusPart, pageId: string, workspaceId: string): Moved | null {
    const status = this.#statusOf(pageId);
    if (!status || optionOf(status.property, status.held)?.part === part) return null;
    const first = optionsOf(status.property).find((option) => option.part === part);
    if (!first) return null;
    const { property, held: before } = status;
    const what = forThePerson(this.#db, () => t("server.history.movedTo", { status: first.name }));
    const change = this.#give(pageId, property, first, what, workspaceId);
    return { property: property.id, before, to: first.id, change };
  }

  #give(
    pageId: string,
    property: Property,
    { id }: Option,
    what: string,
    workspaceId: string,
  ): number {
    const reason = { type: "did", what, workspaceId } as const;
    return this.#pages.together({ by: { kind: "loom" }, client: null, reason }, (pages) => {
      pages.giveValues(pageId, { [property.id]: id });
      return pages.changes()[0]!;
    });
  }

  /** The Status of the Database it is a row of, and what it holds; none for any other Page. */
  #statusOf(pageId: string): { property: Property; held: StoredValue | null } | undefined {
    const home = this.#pages.find(pageId)?.parentId;
    const setup = home ? setupOf(this.#db, home) : null;
    const property = setup && statusOf(setup);
    if (!property) return undefined;
    return { property, held: valueOf(this.#db, pageId, property.id) };
  }
}
