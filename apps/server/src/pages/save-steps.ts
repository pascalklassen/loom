// What happens each time a Page is saved, in the same transaction as the save,
// so that what is kept beside the text never lags behind it: the change itself,
// for its history, its links, and Search's index. What else has to follow the text
// (the Attachments it holds) is one more step in `saveSteps`.

import type { Node } from "@tiptap/pm/model";
import type { Page, PageAuthor, PageEdit } from "@loom/contract";
import { linksIn, pagesLinkedIn, syncedIn } from "@loom/pages";
import { pagesHeld, pagesWithValue } from "../databases/database-table.ts";
import type { WriteTransaction } from "../db/database.ts";
import { keepTextReminders } from "../reminders/text-reminders.ts";
import { indexPage, indexValues, noteCover } from "../search/search-index.ts";
import { authorColumns } from "./author-columns.ts";
import { movedParts } from "./page-parts.ts";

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

/** Keeps which Pages, Workspaces and chats its text links to. */
const keepLinks: SaveStep = (tx, { page, doc }) => {
  if (!doc) return;
  putLinks(tx, page.id, "in_text", pagesLinkedIn(doc));
  const work = JSON.stringify(
    linksIn(doc).flatMap((to) => (to.kind === "workspace" || to.kind === "chat" ? [to.id] : [])),
  );
  tx.run(
    "DELETE FROM page_work_links WHERE from_page = ? AND to_id NOT IN (SELECT value FROM json_each(?))",
    page.id,
    work,
  );
  tx.run(
    "INSERT OR IGNORE INTO page_work_links (from_page, to_id) SELECT ?, value FROM json_each(?)",
    page.id,
    work,
  );
};

function putLinks(
  tx: WriteTransaction,
  pageId: string,
  by: "in_text" | "in_values",
  linksTo: readonly string[],
): void {
  const now = JSON.stringify(linksTo);
  const other = by === "in_text" ? "in_values" : "in_text";
  const gone = "from_page = ? AND to_page NOT IN (SELECT value FROM json_each(?))";
  tx.run(`DELETE FROM page_links WHERE ${gone} AND ${other} = 0`, pageId, now);
  tx.run(`UPDATE page_links SET ${by} = 0 WHERE ${gone}`, pageId, now);
  tx.run(
    `INSERT INTO page_links (from_page, to_page, ${by}, ${other})
     SELECT ?, value, 1, 0 FROM json_each(?) WHERE true
     ON CONFLICT (from_page, to_page) DO UPDATE SET ${by} = 1`,
    pageId,
    now,
  );
}

/** What of a Property changes what its rows hold, or the words for it. */
const changesHeld: ReadonlySet<string> = new Set([
  "there",
  "deleted",
  "type",
  "look",
  "decimals",
  "prefix",
]);

/** The Pages that hold something else as rows after a change, or show it otherwise. */
function holdsOther(tx: WriteTransaction, pageId: string, edit: PageEdit): string[] {
  switch (edit.type) {
    case "made":
    case "value":
    case "moved":
      return [pageId];
    case "setup":
      if (edit.of === "property" && changesHeld.has(edit.field)) return pagesWithValue(tx, edit.id);
      // What it is called, and whether it is there at all.
      if (edit.of === "option" && (edit.field === "name" || edit.field === "there")) {
        return pagesWithValue(tx, edit.in, edit.id);
      }
      return [];
    default:
      return [];
  }
}

/** Has the links to its blocks go on leading to them. */
const followParts: SaveStep = (tx, { page, doc, change: { edit } }) => {
  if (doc && edit.type === "steps") movedParts(tx, page.id, doc, edit.steps);
};

/** Keeps which synced blocks its text has. */
const keepSynced: SaveStep = (tx, { page, doc }) => {
  if (!doc) return;
  const now = JSON.stringify([...syncedIn(doc).keys()]);
  tx.run(
    "DELETE FROM page_synced WHERE page_id = ? AND id NOT IN (SELECT value FROM json_each(?))",
    page.id,
    now,
  );
  tx.run(
    "INSERT OR IGNORE INTO page_synced (id, page_id) SELECT value, ? FROM json_each(?)",
    page.id,
    now,
  );
};

/** Keeps which of its Dates remind. */
const keepReminders: SaveStep = (tx, { page, doc }) => {
  if (doc) keepTextReminders(tx, page.id, doc);
};

/** Has Search find what it says now. Its title Search reads from the Page itself. */
const indexText: SaveStep = (tx, { page, doc }) => {
  if (doc) indexPage(tx, page.id, doc);
};

/** Notes the picture of a cover as one that the Page holds, as those in its text are. */
const holdCover: SaveStep = (tx, { page, change: { edit } }) => {
  if (edit.type === "style" && edit.part === "cover") noteCover(tx, page.id, edit);
};

/** Keeps the links and Search's index of what a Page holds now as a row. */
export function keepHeld(tx: WriteTransaction, pageId: string): void {
  putLinks(tx, pageId, "in_values", pagesHeld(tx, pageId));
  indexValues(tx, pageId);
}

/** The same after a change: another place may show other values, and a Property take them along. */
const followHeld: SaveStep = (tx, { page, change: { edit } }) => {
  for (const row of holdsOther(tx, page.id, edit)) keepHeld(tx, row);
};

/** Run in this order. */
export const saveSteps: readonly SaveStep[] = [
  keepChange,
  keepLinks,
  followParts,
  keepSynced,
  keepReminders,
  indexText,
  holdCover,
  followHeld,
];
