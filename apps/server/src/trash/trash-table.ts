// What is in the Trash, for whoever asks the database: the one place that
// knows. A Page is there when it was deleted, itself or with a Page it is in,
// or when its Project was; a chat or a Workspace when its Project was; a Property
// only when it was deleted itself. These are SQL conditions, so that a query over
// many (a list, Search) asks once.

import type { PageAuthor, TrashEntry } from "@loom/contract";
import type { WriteTransaction } from "../db/database.ts";
import { authorColumns } from "../pages/author-columns.ts";

/** Whether the Project whose id is in this column is in the Trash. */
export const projectInTrash = (projectId: string): string =>
  `${projectId} IN (SELECT id FROM trash WHERE kind = 'project')`;

/** Whether a row of `pages` is in the Trash; the query calls the table by that name. */
export const pageInTrash = `(pages.trashed_with IS NOT NULL OR ${projectInTrash("pages.project_id")})`;

/**
 * Whether a row of `pages` is a Template or in one; the query calls the table by that name.
 * What lists Pages, counts them or reckons with them leaves these out, as
 * `outsideTemplates` of the contract does for a list of them.
 */
export const pageInTemplate = "pages.template IS NOT NULL";

/** Whether the Property whose id is in this column is in the Trash. */
export const propertyIdInTrash = (propertyId: string): string =>
  `${propertyId} IN (SELECT id FROM trash WHERE kind = 'property')`;

/** Whether a row of `properties` is in the Trash; the query calls the table by that name. */
export const propertyInTrash = propertyIdInTrash("properties.id");

/** Who deletes something, and when. */
export interface Deletion {
  by: PageAuthor;
  at: number;
  /** The Session's turn it is part of. */
  turn?: string | undefined;
}

export function putInTrash(
  tx: WriteTransaction,
  { kind, id }: { kind: TrashEntry["kind"]; id: string },
  { by, at, turn }: Deletion,
): void {
  const { author, author_id } = authorColumns(by);
  tx.run(
    "INSERT INTO trash (id, kind, at, author, author_id, turn) VALUES (?, ?, ?, ?, ?, ?)",
    id,
    kind,
    at,
    author,
    author_id,
    turn ?? null,
  );
}

export function takeFromTrash(tx: WriteTransaction, id: string): void {
  tx.run("DELETE FROM trash WHERE id = ?", id);
}

/** Lets go of the entries of rows of which none is left. */
export function dropLostRows(tx: WriteTransaction): void {
  tx.run(
    `DELETE FROM trash WHERE kind = 'rows'
       AND id NOT IN (SELECT trashed_with FROM pages WHERE trashed_with IS NOT NULL)`,
  );
}

/** Lets go of the Properties that went for good with their Database. */
export function dropLostProperties(tx: WriteTransaction): void {
  tx.run("DELETE FROM trash WHERE kind = 'property' AND id NOT IN (SELECT id FROM properties)");
}
