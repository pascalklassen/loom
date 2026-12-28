// What happens each time a Page is saved, in the same transaction as the save,
// so that what is kept beside the text never lags behind it: the change itself,
// for its history. What else has to follow the text (its links, Search's index,
// the Attachments it holds) is one more step in `saveSteps`.

import type { Node } from "@tiptap/pm/model";
import type { Page, PageAuthor, PageEdit } from "@loom/contract";
import type { WriteTransaction } from "../db/database.ts";

/** A Page just saved, and the change that made it so. */
export interface SavedPage {
  page: Page;
  /** The whole document as it is now. */
  doc: Node;
  format: number;
  change: { at: number; by: PageAuthor; client: string | null; edit: PageEdit };
}

/** Throwing takes the whole save back. */
export type SaveStep = (tx: WriteTransaction, saved: SavedPage) => void;

/** Keeps the change, with who made it and when. */
const keepChange: SaveStep = (tx, { page, format, change: { at, by, client, edit } }) => {
  tx.run(
    `INSERT INTO page_changes (page_id, at, author, author_id, client, edit, format, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    page.id,
    at,
    by.kind,
    by.kind === "person" ? (by.deviceId ?? null) : by.kind === "session" ? by.sessionId : null,
    client,
    JSON.stringify(edit),
    format,
    edit.type === "steps" ? edit.version : null,
  );
};

/** Run in this order. */
export const saveSteps: readonly SaveStep[] = [keepChange];
