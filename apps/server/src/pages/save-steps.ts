// What happens each time a Page is saved, in the same transaction as the save,
// so that what is kept beside the text never lags behind it: the change itself,
// for its history, its links, and Search's index. What else has to follow the text
// (the Attachments it holds) is one more step in `saveSteps`.

import type { Node } from "@tiptap/pm/model";
import type { Page, PageAuthor, PageEdit } from "@loom/contract";
import { linksIn } from "@loom/pages";
import type { WriteTransaction } from "../db/database.ts";
import { indexPage } from "../search/search-index.ts";
import { authorColumns } from "./author-columns.ts";

/** A Page just saved, and the change that made it so. */
export interface SavedPage {
  page: Page;
  /** The whole document as it is now. */
  doc: Node;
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

/** Keeps which Pages, Workspaces and chats it links to. */
const keepLinks: SaveStep = (tx, { page, doc, change: { edit } }) => {
  if (edit.type !== "made" && edit.type !== "steps") return;
  const work = linksIn(doc).flatMap((to) =>
    to.kind === "workspace" || to.kind === "chat" ? [to.id] : [],
  );
  for (const [table, column, ids] of [
    ["page_links", "to_page", page.linksTo],
    ["page_work_links", "to_id", work],
  ] as const) {
    const now = JSON.stringify(ids);
    tx.run(
      `DELETE FROM ${table} WHERE from_page = ? AND ${column} NOT IN (SELECT value FROM json_each(?))`,
      page.id,
      now,
    );
    tx.run(
      `INSERT OR IGNORE INTO ${table} (from_page, ${column}) SELECT ?, value FROM json_each(?)`,
      page.id,
      now,
    );
  }
};

/** Has Search find what it says now. Its title Search reads from the Page itself. */
const indexText: SaveStep = (tx, { page, doc, change: { edit } }) => {
  if (edit.type === "made" || edit.type === "steps") indexPage(tx, page.id, doc);
};

/** Run in this order. */
export const saveSteps: readonly SaveStep[] = [keepChange, keepLinks, indexText];
