// What happens each time a Page is saved, in the same transaction as the save,
// so that what is kept beside the text never lags behind it: the change itself,
// for its history, its links, and Search's index. What else has to follow the text
// (the Attachments it holds) is one more step in `saveSteps`.

import type { Node } from "@tiptap/pm/model";
import type { Page, PageAuthor, PageEdit } from "@loom/contract";
import { pagesWithValue } from "../databases/database-table.ts";
import type { WriteTransaction } from "../db/database.ts";
import { indexPage, indexValues } from "../search/search-index.ts";
import { authorColumns } from "./author-columns.ts";

/** A Page just saved, and the change that made it so. */
export interface SavedPage {
  page: Page;
  /** The whole document as it is now, where the change was to it. */
  doc: Node | undefined;
  format: number;
  change: { at: number; by: PageAuthor; client: string | null; edit: PageEdit };
  /** What it belongs to (`MadeBy`), if anything. */
  turn: string | undefined;
}

/** Throwing takes the whole save back. */
export type SaveStep = (tx: WriteTransaction, saved: SavedPage) => void;

/** Keeps the change, with who made it and when. */
const keepChange: SaveStep = (tx, { page, format, turn, change: { at, by, client, edit } }) => {
  const { author, author_id } = authorColumns(by);
  tx.run(
    `INSERT INTO page_changes (page_id, at, author, author_id, client, edit, format, version, turn)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    page.id,
    at,
    author,
    author_id,
    client,
    JSON.stringify(edit),
    format,
    edit.type === "steps" ? edit.version : null,
    turn ?? null,
  );
};

/** Keeps which Pages it links to. */
const keepLinks: SaveStep = (tx, { page, change: { edit } }) => {
  if (edit.type !== "made" && edit.type !== "steps") return;
  const now = JSON.stringify(page.linksTo);
  tx.run(
    "DELETE FROM page_links WHERE from_page = ? AND to_page NOT IN (SELECT value FROM json_each(?))",
    page.id,
    now,
  );
  tx.run(
    "INSERT OR IGNORE INTO page_links (from_page, to_page) SELECT ?, value FROM json_each(?)",
    page.id,
    now,
  );
};

/** Has Search find what it says now. Its title Search reads from the Page itself. */
const indexText: SaveStep = (tx, { page, doc }) => {
  if (doc) indexPage(tx, page.id, doc);
};

/** The same for what it holds as a row, which another place may show and a Property take along. */
const indexHeld: SaveStep = (tx, { page, change: { edit } }) => {
  if (edit.type === "made" || edit.type === "value" || edit.type === "moved") {
    indexValues(tx, page.id);
  } else if (edit.type === "setup" && edit.of === "property" && edit.field === "there") {
    for (const row of pagesWithValue(tx, edit.id)) indexValues(tx, row);
  }
};

/** Run in this order. */
export const saveSteps: readonly SaveStep[] = [keepChange, keepLinks, indexText, indexHeld];
