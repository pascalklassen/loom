// A single change to a Page, as its row keeps it (`page_changes`).

import type { PageChange, PageEdit } from "@loom/contract";
import { authorOf, type AuthorColumns } from "./author-columns.ts";

export interface ChangeRow extends AuthorColumns {
  id: number;
  at: number;
  client: string | null;
  edit: string;
  format: number;
  version: number | null;
}

export const changeFrom = (row: ChangeRow): PageChange => ({
  id: row.id,
  at: row.at,
  by: authorOf(row),
  client: row.client,
  edit: JSON.parse(row.edit) as PageEdit,
});
