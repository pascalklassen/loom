// The Dates in the texts of Pages that have a reminder of their own: which there are, what
// is due, and what is said of them. When is for Reminders to ask (reminders.ts).

import { pageTitle, spanOf, type Day, type Page, type Reminded } from "@loom/contract";
import { dueAt, momentsOf, type Moment } from "@loom/databases";
import { leafWords, remindersIn } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import type { Database, WriteTransaction } from "../db/database.ts";
import { linkNameIn } from "../pages/link-names.ts";

/** One moment at which a text says something. */
export interface SaidInText {
  page: string;
  /** The Date's day. */
  day: Day;
  moment: Moment;
}

/** No more of a line than a message has room for. */
const longestLine = 140;

/** Keeps those of a text, in the transaction that saves it. */
export function keepTextReminders(tx: WriteTransaction, pageId: string, doc: Node): void {
  const values = JSON.stringify(remindersIn(doc).map(({ value }) => value));
  tx.run(
    `DELETE FROM text_reminders
     WHERE page_id = ? AND value NOT IN (SELECT value FROM json_each(?))`,
    pageId,
    values,
  );
  tx.run(
    "INSERT OR IGNORE INTO text_reminders (page_id, value) SELECT ?, value FROM json_each(?)",
    pageId,
    values,
  );
}

/** Whether any text reminds of a day that isn't over. */
export const hasTextReminders = (db: Database, today: Day): boolean =>
  db.get("SELECT 1 FROM text_reminders WHERE substr(value, 1, 10) >= ? LIMIT 1", today) !==
  undefined;

/** What became due in texts after `from` and until `to`. */
export function dueInTexts(db: Database, from: Moment, to: Moment): SaidInText[] {
  return db
    .all<{ page: string; value: string }>(
      `SELECT page_id AS page, value FROM text_reminders
       WHERE substr(value, 1, 10) >= ? ORDER BY page_id, value`,
      to.slice(0, 10),
    )
    .flatMap(({ page, value }) => {
      const moment = dueAt({}, value, from, to);
      return moment === null ? [] : [{ page, day: spanOf(value)!.from, moment }];
    });
}

/** What a text says of one day now, by the moments it was reminded at; null once none of it stands there. */
export function saidOf(
  db: Database,
  page: Page,
  { text, day, moments }: { text: Node; day: Day; moments: ReadonlySet<Moment> },
): Omit<Reminded, "id"> | null {
  const rows = remindersIn(text)
    .filter(
      ({ value }) =>
        spanOf(value)!.from === day && momentsOf({}, value).some((each) => moments.has(each)),
    )
    .map(({ value, line }) => ({
      id: page.id,
      title: wordsOf(db, line) || pageTitle(page),
      at: spanOf(value)!.at,
    }))
    .toSorted((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
  return rows.length === 0 ? null : { in: { id: page.id, title: page.title }, day, rows };
}

/** The line around a Date, without the gap it leaves. */
function wordsOf(db: Database, line: Node): string {
  const words = line
    .textBetween(0, line.content.size, " ", (leaf) =>
      leafWords(leaf, (to) => linkNameIn(db, to) ?? ""),
    )
    .replaceAll(/\s+/g, " ")
    .replaceAll(/ (?=[.,;:!?)])/g, "")
    .trim();
  return words.length > longestLine ? `${words.slice(0, longestLine).trimEnd()}…` : words;
}
