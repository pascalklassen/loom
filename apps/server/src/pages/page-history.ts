// A Page's history: its Versions, and the single changes between them
// (docs/adr/0008-pages-live-in-looms-database.md).
//
// The newest Version is the Page as it is now, so it holds no content. As
// someone else's change comes in, what the Page said before it is put into that
// Version, and the next one starts. A save therefore costs one small row, and
// nothing anyone wrote goes by without a Version. What changes a Page without a Version
// of its own (a row moved to another Database, or a Property that comes or goes) puts it
// in before (`keepNewest`); it is still the Page as it is now until the next.

import { deflateRawSync, inflateRawSync } from "node:zlib";
import type { Schema } from "@tiptap/pm/model";
import { Step, type StepMap } from "@tiptap/pm/transform";
import {
  databaseSetup,
  keptWholeSince,
  type DatabaseSetup,
  type OpenedVersion,
  type PageAuthor,
  type PageChange,
  type PageContent,
  type PageEdit,
  type PageStyle,
  type PageVersion,
  type RowValues,
  type StoredValue,
  type VersionReason,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  emptyPage,
  formatAfter,
  migratePage,
  pageSchema,
  readPage,
  schemaOf,
  schemaToKeep,
  stepsBetween,
  type KeptSchema,
  type PageDoc,
  type PageMigration,
} from "@loom/pages";
import { sameValue, setupChangesInWords, withSetupEdit } from "@loom/databases";
import type { Database, WriteTransaction } from "../db/database.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { authorColumns, authorOf, type AuthorColumns } from "./author-columns.ts";
import { changeFrom, type ChangeRow } from "./change-row.ts";
import { PageError } from "./page-error.ts";
import { partOf, type PageSince } from "./page-undo.ts";

/** The person's sitting is over once they changed nothing for this long. */
const sittingEndsAfterMs = 30 * 60_000;

/** Who makes a change, and what it belongs to. */
export interface MadeBy {
  by: PageAuthor;
  /**
   * Changes of one turn make one Version: a Session's turn, or one thing Loom or
   * the person does at once. Without it the person's go together by sitting, and
   * each of the others is a Version of its own.
   */
  turn?: string;
  /** What the history says beside who it was. The first change of a Version gives it. */
  reason?: VersionReason;
}

/** One change of a row's value, and which it is. */
export type ValueChanged = Extract<PageEdit, { type: "value" }> & {
  id: number;
  turn: string | null;
};

interface VersionRow extends AuthorColumns {
  id: number;
  at: number;
  turn: string | null;
  reason: string | null;
  change_id: number;
  format: number | null;
  content: Uint8Array | null;
}
const listed = "id, at, author, author_id, turn, reason, change_id";

/** The Page's row, as far as its history needs it. */
export interface PageAsKept {
  id: string;
  title: string;
  icon: string | null;
  /** How it looks, as JSON. */
  style: string | null;
  doc: string;
  format: number;
  /** What it holds as a row, and how it is set up as a Database, if it is one. */
  values?: RowValues;
  setup?: DatabaseSetup;
}

const contentOf = ({ title, icon, style, doc, values, setup }: PageAsKept): PageContent => ({
  title,
  icon,
  ...(style === null ? {} : { style: JSON.parse(style) as PageStyle }),
  doc: JSON.parse(doc) as PageDoc,
  ...(values ? { values } : {}),
  ...(setup ? { setup } : {}),
});

const versionFrom = (row: VersionRow): PageVersion => ({
  id: row.id,
  at: row.at,
  by: authorOf(row),
  reason: row.reason === null ? null : (JSON.parse(row.reason) as VersionReason),
});

export class PageHistory {
  readonly #db: Database;
  readonly #migrations: readonly PageMigration[];
  readonly #format: number;

  constructor(db: Database, migrations: readonly PageMigration[]) {
    this.#db = db;
    this.#migrations = migrations;
    this.#format = formatAfter(migrations);
  }

  // -- as a Page is saved

  /**
   * Takes the change just kept into the newest Version, or starts one with it;
   * `before` is the Page as it was, or null for a new one. Answers whether the
   * Page has other Versions with it.
   */
  took(
    tx: WriteTransaction,
    pageId: string,
    before: PageAsKept | null,
    change: MadeBy & { at: number; edit: PageEdit },
  ): boolean {
    const changeId = this.newestChange(pageId);
    const newest = tx.get<VersionRow>(
      `SELECT ${listed} FROM page_versions WHERE page_id = ? ORDER BY id DESC LIMIT 1`,
      pageId,
    );
    if (
      newest &&
      goesOn(newest, change) &&
      !(isTogether(newest) && this.#takesTyped(tx, pageId, newest, changeId, change))
    ) {
      tx.run(
        "UPDATE page_versions SET at = ?, change_id = ?, format = NULL, content = NULL WHERE id = ?",
        change.at,
        changeId,
        newest.id,
      );
      return false;
    }
    if (this.#rejoined(tx, pageId, changeId, change)) return true;
    if (before) this.keepNewest(tx, before);
    const { author, author_id } = authorColumns(change.by);
    tx.run(
      `INSERT INTO page_versions (page_id, at, author, author_id, turn, reason, change_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      pageId,
      change.at,
      author,
      author_id,
      change.turn ?? null,
      change.reason ? JSON.stringify(change.reason) : null,
      changeId,
    );
    return true;
  }

  /**
   * Puts into the newest Version what the Page says: before the next one starts, or
   * before something changes that without a change to the Page itself. What is in it
   * already stays, until the Version goes on.
   */
  keepNewest(tx: WriteTransaction, page: PageAsKept): void {
    tx.run(
      `UPDATE page_versions SET format = ?, content = ?
       WHERE id = (SELECT max(id) FROM page_versions WHERE page_id = ?) AND content IS NULL`,
      page.format,
      deflateRawSync(JSON.stringify(contentOf(page))),
      page.id,
    );
  }

  /**
   * A Session's turn has one Version, also when the person types meanwhile: the
   * turn's next change goes on with it, and takes in what they typed. Not when it
   * takes any of their words away again, or they went back to a Version: what the
   * Page said then would be in none.
   */
  #rejoined(
    tx: WriteTransaction,
    pageId: string,
    changeId: number,
    change: MadeBy & { at: number; edit: PageEdit },
  ): boolean {
    const { by, turn, at } = change;
    if (by.kind !== "session" || turn === undefined) return false;
    const own = tx.get<VersionRow>(
      `SELECT ${listed} FROM page_versions
       WHERE page_id = ? AND turn = ? AND author_id = ? ORDER BY id DESC LIMIT 1`,
      pageId,
      turn,
      by.sessionId,
    );
    if (!own) return false;
    const others = tx.get<{ count: number }>(
      `SELECT count(*) AS count FROM page_versions
       WHERE page_id = ? AND id > ? AND (author != 'person' OR turn IS NOT NULL)`,
      pageId,
      own.id,
    )!;
    if (others.count > 0 || this.#takesTyped(tx, pageId, own, changeId, change)) return false;
    tx.run("DELETE FROM page_versions WHERE page_id = ? AND id > ?", pageId, own.id);
    tx.run(
      `UPDATE page_versions SET at = ?, change_id = ?, reason = ?, format = NULL, content = NULL
       WHERE id = ?`,
      at,
      changeId,
      JSON.stringify({ type: "together" } satisfies VersionReason),
      own.id,
    );
    return true;
  }

  /**
   * Whether a turn's change takes away what the person typed since its Version
   * `own` began, also what that has taken in already.
   */
  #takesTyped(
    tx: WriteTransaction,
    pageId: string,
    own: VersionRow,
    changeId: number,
    { turn, edit }: MadeBy & { edit: PageEdit },
  ): boolean {
    const start = tx.get<{ change_id: number }>(
      "SELECT change_id FROM page_versions WHERE page_id = ? AND id < ? ORDER BY id DESC LIMIT 1",
      pageId,
      own.id,
    );
    const since = tx.all<ChangeRow & { turn: string | null }>(
      "SELECT * FROM page_changes WHERE page_id = ? AND id > ? AND id < ? ORDER BY id",
      pageId,
      start?.change_id ?? 0,
      changeId,
    );
    return takesAway(
      edit,
      since.map((row) => ({ edit: changeFrom(row).edit, typed: row.turn !== turn })),
    );
  }

  /** The id of a Page's newest change, also once the changes themselves are gone. */
  newestChange(pageId: string): number {
    const row = this.#db.get<{ id: number }>(
      `SELECT max(
         coalesce((SELECT max(id) FROM page_changes WHERE page_id = ?1), 0),
         coalesce((SELECT max(change_id) FROM page_versions WHERE page_id = ?1), 0)
       ) AS id`,
      pageId,
    );
    return row?.id ?? 0;
  }

  // -- reading it

  /** The newest first. */
  versions(pageId: string): PageVersion[] {
    return this.#db
      .all<VersionRow>(
        `SELECT ${listed} FROM page_versions WHERE page_id = ? ORDER BY id DESC`,
        pageId,
      )
      .map(versionFrom);
  }

  /** Those of a Database, each with what it did to the setup, in words. */
  versionsOfDatabase(page: PageAsKept, titleOf: (pageId: string) => string): PageVersion[] {
    let before: PageContent | null = null;
    return this.#db
      .all<VersionRow>("SELECT * FROM page_versions WHERE page_id = ? ORDER BY id", page.id)
      .map((row, at, all) => {
        // The newest may be kept already, and is still what the Page is now.
        const content = at === all.length - 1 ? contentOf(page) : this.#read(row, page);
        const did = forThePerson(this.#db, () => setupInWordsOf(before, content, titleOf));
        before = content;
        return { ...versionFrom(row), ...(did ? { did } : {}) };
      })
      .toReversed();
  }

  /**
   * How a Database was set up once its Page's change `changeId`, or whichever came last
   * before that, was made; null while it was none. Of a time whose single changes are
   * gone it is as of the last Version before.
   */
  setupAsOf(page: PageAsKept, changeId: number): DatabaseSetup | null {
    const start = this.#db.get<VersionRow>(
      `SELECT * FROM page_versions WHERE page_id = ? AND change_id <= ? ORDER BY id DESC LIMIT 1`,
      page.id,
      changeId,
    );
    const changes = this.#db.all<ChangeRow>(
      `SELECT * FROM page_changes WHERE page_id = ? AND id > ? AND id <= ?
         AND edit ->> 'type' IN ('made', 'setup') ORDER BY id`,
      page.id,
      start?.change_id ?? 0,
      changeId,
    );
    const led = changes.reduce<DatabaseSetup | null>(
      (setup, row) => {
        const { edit } = changeFrom(row);
        if (edit.type === "made") return edit.content?.setup ?? null;
        return edit.type === "setup" ? withSetupEdit(setup, edit) : setup;
      },
      start ? (this.#read(start, page).setup ?? null) : null,
    );
    return led && databaseSetup.parse(led);
  }

  /**
   * The change a Version ends with, null for the newest, which goes on until now; and
   * the one the Version before it ends with, undefined without one.
   */
  endOf(pageId: string, versionId: number): { end: number | null; endBefore?: number } {
    const [version, before] = this.#withBefore(pageId, versionId);
    return {
      end: this.#isNewest(pageId, versionId) ? null : version.change_id,
      ...(before ? { endBefore: before.change_id } : {}),
    };
  }

  #isNewest(pageId: string, versionId: number): boolean {
    return !this.#db.get(
      "SELECT 1 FROM page_versions WHERE page_id = ? AND id > ?",
      pageId,
      versionId,
    );
  }

  /** What a Version said, and the one before it. */
  open(page: PageAsKept, versionId: number, titleOf: (pageId: string) => string): OpenedVersion {
    const [version, before] = this.#withBefore(page.id, versionId);
    const isNewest = this.#isNewest(page.id, versionId);
    const content = isNewest ? contentOf(page) : this.#read(version, page);
    const saidBefore = before ? this.#read(before, page) : null;
    const did = forThePerson(this.#db, () =>
      setupInWordsOf(saidBefore, content, titleOf, { whole: true }),
    );
    return {
      ...versionFrom(version),
      ...(did ? { did } : {}),
      format: this.#format,
      content,
      before: saidBefore,
    };
  }

  /**
   * The single changes a Version is made of, and what the Page said before the
   * first of them: applied to that in order, they lead to the Version. Null once
   * they aren't kept any more.
   */
  changesOf(
    page: PageAsKept,
    versionId: number,
  ): { before: PageContent; changes: PageChange[] } | null {
    const [version, previous] = this.#withBefore(page.id, versionId);
    const changes = this.#db.all<ChangeRow>(
      "SELECT * FROM page_changes WHERE page_id = ? AND id > ? AND id <= ? ORDER BY id",
      page.id,
      previous?.change_id ?? 0,
      version.change_id,
    );
    const first = changes[0];
    if (!first || changes.some(({ format }) => format !== this.#format)) return null;
    const before = previous ? this.#read(previous, page) : madeAs(changeFrom(first).edit);
    return before && { before, changes: changes.map(changeFrom) };
  }

  /** Each change of what these rows held for a Property, by row, as far as they are kept. */
  valueChanges(propertyId: string, rows: readonly string[]): Map<string, ValueChanged[]> {
    const changes = this.#db.all<
      Pick<ChangeRow, "id" | "edit"> & { page_id: string; turn: string }
    >(
      `SELECT id, page_id, turn, edit FROM page_changes
       WHERE page_id IN (SELECT value FROM json_each(?))
         AND edit ->> 'type' = 'value' AND edit ->> 'property' = ? ORDER BY id`,
      JSON.stringify(rows),
      propertyId,
    );
    const read = changes.map(({ id, page_id: row, turn, edit }) => ({
      ...(JSON.parse(edit) as Extract<PageEdit, { type: "value" }>),
      row,
      id,
      turn,
    }));
    return Map.groupBy(read, ({ row }) => row);
  }

  /**
   * What each row held for a Property before the change `from`, or null where someone gave
   * it a value since that wasn't taken back again. A row that isn't among them holds what
   * it did; one that was made since held nothing.
   */
  heldBefore(propertyId: string, from: number): Map<string, { value: StoredValue | null } | null> {
    const changes = this.#db.all<{ row: string; edit: string }>(
      `SELECT page_id AS row, iif(edit ->> 'type' = 'value', edit, json_object(
           'value', edit -> ('$.content.values."' || ?1 || '"'),
           'before', NULL,
           'settled', iif(edit ->> 'settled' = ?1, json('true'), NULL))) AS edit
       FROM page_changes
       WHERE id >= ?2 AND CASE edit ->> 'type'
         WHEN 'value' THEN edit ->> 'property' = ?1
         WHEN 'made' THEN edit -> ('$.content.values."' || ?1 || '"') IS NOT NULL
         ELSE 0 END
       ORDER BY id`,
      propertyId,
      from,
    );
    const read = changes.map(({ row, edit }) => ({
      row,
      ...(JSON.parse(edit) as Pick<ValueChanged, "before" | "value" | "settled">),
    }));
    return new Map(
      [...Map.groupBy(read, ({ row }) => row)].map(([row, all]) => {
        const given = all.filter(({ settled }) => !settled);
        const isGiven = given.length > 0 && !sameValue(given[0]!.before, given.at(-1)!.value);
        return [row, isGiven ? null : { value: all[0]!.before }];
      }),
    );
  }

  /** The Pages whose value for a Property followed from its setup at the change `from` or later. */
  settledSince(propertyId: string, from: number): string[] {
    return this.#db
      .all<{ page_id: string }>(
        `SELECT DISTINCT page_id FROM page_changes
         WHERE id >= ? AND edit ->> 'type' = 'value' AND edit ->> 'property' = ?
           AND edit ->> 'settled' IS NOT NULL`,
        from,
        propertyId,
      )
      .map(({ page_id: row }) => row);
  }

  /**
   * Everything done to a Page from its change `from` on, and whether it is one of
   * those that are to be taken back. The text before that is worked out from the last Version whole.
   */
  since(
    page: PageAsKept,
    from: number,
    isOurs: (change: { id: number; turn: string | null }) => boolean,
  ): PageSince {
    const start = this.#db.get<VersionRow>(
      "SELECT * FROM page_versions WHERE page_id = ? AND change_id < ? ORDER BY id DESC LIMIT 1",
      page.id,
      from,
    );
    const rows = this.#db.all<ChangeRow & { turn: string | null }>(
      "SELECT * FROM page_changes WHERE page_id = ? AND id > ? ORDER BY id",
      page.id,
      start?.change_id ?? 0,
    );
    const readable = rows.every(({ format }) => format === this.#format);
    const changes = rows.map(({ turn, ...row }) => {
      const { edit } = changeFrom(row);
      const steps = readable && edit.type === "steps" ? edit.steps.map(readStep) : [];
      return { id: row.id, edit, steps, ours: isOurs({ id: row.id, turn }) };
    });
    const first = changes[0]?.edit;
    const content = start ? this.#read(start, page) : first && madeAs(first);
    let text = readable && content ? readPage(content.doc) : null;
    for (const { id, steps } of changes) {
      if (id < from) for (const step of steps) text = text && step.apply(text).doc;
    }
    return { text, changes: changes.filter(({ id }) => id >= from) };
  }

  #withBefore(pageId: string, versionId: number): [VersionRow, VersionRow | undefined] {
    const [version, before] = this.#db.all<VersionRow>(
      "SELECT * FROM page_versions WHERE page_id = ? AND id <= ? ORDER BY id DESC LIMIT 2",
      pageId,
      versionId,
    );
    if (version?.id !== versionId) {
      throw new PageError("not-found", () => t("refused.pages.versionGone"));
    }
    return [version, before];
  }

  /** What a Version says, in this build's format, or an earlier one's. */
  #read({ content, format }: VersionRow, page: PageAsKept, to = this.#format): PageContent {
    if (content === null || format === null) return contentOf(page);
    const { doc, setup, ...rest } = JSON.parse(inflateRawSync(content).toString()) as PageContent;
    return {
      ...rest,
      doc: migratePage(doc, format, this.#migrations, to),
      // One kept before a View had all its settings of today has the plain ones.
      ...(setup ? { setup: databaseSetup.parse(setup) } : {}),
    };
  }

  // -- letting go of it

  /**
   * After 30 days only the last Version of each day is left, and none of the
   * single changes. Those go by whole Versions, so that what is left of them
   * always starts where a Version ends.
   */
  thinOut(now: number): void {
    const since = keptWholeSince(now);
    const versions = this.#db.all<{ id: number }>(
      `SELECT id FROM (
         SELECT id, row_number() OVER (
           PARTITION BY page_id, date(at / 1000, 'unixepoch', 'localtime') ORDER BY id DESC
         ) AS nth
         FROM page_versions WHERE at < ?
       ) WHERE nth > 1`,
      since,
    );
    const changes = this.#db
      .all<{ page_id: string; until: number }>(
        "SELECT page_id, max(change_id) AS until FROM page_versions WHERE at < ? GROUP BY page_id",
        since,
      )
      .filter(({ page_id, until }) =>
        this.#db.get(
          "SELECT 1 FROM page_changes WHERE page_id = ? AND id <= ? LIMIT 1",
          page_id,
          until,
        ),
      );
    if (versions.length === 0 && changes.length === 0) return;
    this.#db.write((tx) => {
      for (const { id } of versions) tx.run("DELETE FROM page_versions WHERE id = ?", id);
      for (const { page_id, until } of changes) {
        tx.run("DELETE FROM page_changes WHERE page_id = ? AND id <= ?", page_id, until);
      }
    });
  }

  // -- a new format

  /**
   * Keeps how to read this build's format, for a later one that carries its
   * changes along. A build that knows fewer kinds of block, of the same format,
   * takes none of them away.
   */
  keepFormat(): void {
    const before = this.#keptFormat(this.#format);
    const { nodes, marks } = schemaToKeep(pageSchema);
    const schema = JSON.stringify({
      nodes: { ...before?.nodes, ...nodes },
      marks: { ...before?.marks, ...marks },
    });
    if (schema === JSON.stringify(before)) return;
    this.#db.write((tx) =>
      tx.run(
        `INSERT INTO page_formats (format, schema) VALUES (?, ?)
         ON CONFLICT (format) DO UPDATE SET schema = excluded.schema`,
        this.#format,
        schema,
      ),
    );
  }

  #keptFormat(format: number): KeptSchema | undefined {
    const row = this.#db.get<{ schema: string }>(
      "SELECT schema FROM page_formats WHERE format = ?",
      format,
    );
    return row && (JSON.parse(row.schema) as KeptSchema);
  }

  /**
   * Turns the single changes of a Page that is brought up from an older format
   * into changes of this one: the text is written again change by change in its
   * old format, and what each did to it is worked out in the new one, in which the
   * Page is `now`, at `version`. No open copy can go on from them, so their rows
   * name no version.
   */
  carryAlong(tx: WriteTransaction, page: PageAsKept, now: PageDoc, version: number): void {
    try {
      this.#carry(tx, page, now, version);
    } catch (error) {
      // The Versions are still all there; only Undo ends here.
      console.error(`[pages] The single changes of Page ${page.id} stay in their format:`, error);
    }
  }

  #carry(tx: WriteTransaction, page: PageAsKept, now: PageDoc, version: number): void {
    const rows = this.#db.all<ChangeRow>(
      "SELECT * FROM page_changes WHERE page_id = ? AND format = ? ORDER BY id",
      page.id,
      page.format,
    );
    if (rows.length === 0) return;
    const start = this.#db.get<VersionRow>(
      "SELECT * FROM page_versions WHERE page_id = ? AND change_id < ? ORDER BY id DESC LIMIT 1",
      page.id,
      rows[0]!.id,
    );
    const first = start
      ? this.#read(start, page, page.format)
      : madeAs(JSON.parse(rows[0]!.edit) as PageEdit);
    if (!first) throw new Error("It isn't known what the Page said before them");

    const kept = this.#keptFormat(page.format);
    const oldSchema = kept ? schemaOf(kept) : pageSchema;
    const up = (doc: PageDoc) => migratePage(doc, page.format, this.#migrations);
    let old = oldSchema.nodeFromJSON(first.doc);
    let doc = readPage(up(first.doc as PageDoc));
    let count = 0;
    const carried = rows.map(({ id, edit }) => {
      const change = JSON.parse(edit) as PageEdit;
      if (change.type === "made" && change.content) {
        const made = up(change.content.doc as PageDoc);
        return { id, edit: { ...change, content: { ...change.content, doc: made } } };
      }
      if (change.type !== "steps") return { id, edit: change };
      const steps: Step[] = [];
      for (const step of joined(change.steps, oldSchema)) {
        const result = step.apply(old);
        if (!result.doc) throw new Error(result.failed ?? "A step doesn't fit");
        old = result.doc;
        const next = readPage(up(old.toJSON() as PageDoc));
        steps.push(...stepsBetween(doc, next));
        doc = next;
      }
      const before = count;
      count += steps.length;
      return { id, edit: { ...change, steps: steps.map(toJson) }, before };
    });
    if (!doc.eq(readPage(now))) throw new Error("They don't lead to what the Page says");

    // They end at the version the Page has from now on.
    const base = Math.max(0, version - count);
    for (const { id, edit, before } of carried) {
      if (edit.type === "steps" && edit.steps.length === 0) {
        tx.run("DELETE FROM page_changes WHERE id = ?", id);
        continue;
      }
      tx.run(
        "UPDATE page_changes SET edit = ?, format = ?, version = NULL WHERE id = ?",
        JSON.stringify(before === undefined ? edit : { ...edit, version: base + before }),
        this.#format,
        id,
      );
    }
  }
}

/** What a Version did to a Database's setup, in words; undefined where there was none. */
function setupInWordsOf(
  before: PageContent | null,
  { setup }: PageContent,
  titleOf: (pageId: string) => string,
  told: { whole?: boolean } = {},
): string[] | undefined {
  if (!setup && !before?.setup) return undefined;
  // A Page's first Version changed nothing.
  return before ? setupChangesInWords(before.setup, setup, titleOf, told) : [];
}

/** Whether a change still belongs to the newest Version. */
function goesOn(newest: VersionRow, { by, turn, at }: MadeBy & { at: number }): boolean {
  if (newest.author !== by.kind || newest.turn !== (turn ?? null)) return false;
  if (by.kind === "session" && newest.author_id !== by.sessionId) return false;
  return turn !== undefined || (by.kind === "person" && at - newest.at < sittingEndsAfterMs);
}

/** Whether the turn's Version took in what the person typed meanwhile. */
const isTogether = ({ reason }: VersionRow): boolean =>
  reason !== null && (JSON.parse(reason) as VersionReason).type === "together";

/** Whether a change takes away, or writes over, any of what was typed before it. */
function takesAway(edit: PageEdit, before: readonly { edit: PageEdit; typed: boolean }[]): boolean {
  if (edit.type !== "steps") {
    return before.some((each) => each.typed && partOf(each.edit) === partOf(edit));
  }
  let brought: { from: number; to: number }[] = [];
  const past = (map: StepMap) => {
    brought = brought.map(({ from, to }) => ({ from: map.map(from, 1), to: map.map(to, -1) }));
  };
  for (const { edit: earlier, typed } of before) {
    for (const map of mapsOf(earlier)) {
      past(map);
      if (!typed) continue;
      map.forEach((_from, _to, from, to) => {
        if (to > from) brought.push({ from, to });
      });
    }
  }
  return mapsOf(edit).some((map) => {
    let takes = false;
    map.forEach((from, to) => {
      takes ||= brought.some((words) => from < words.to && to > words.from);
    });
    past(map);
    return takes;
  });
}

const mapsOf = (edit: PageEdit): StepMap[] =>
  edit.type === "steps" ? edit.steps.map((step) => readStep(step).getMap()) : [];

const readStep = (step: unknown): Step => Step.fromJSON(pageSchema, step);

/** What a Page was made as. Before that was kept, it was always one empty line. */
const madeAs = (edit: PageEdit): PageContent | null =>
  edit.type === "made" ? (edit.content ?? { title: "", doc: emptyPage() }) : null;

const toJson = (step: Step) => step.toJSON() as { stepType: string };

/** The steps, those of one word typed as one, so there are fewer to work out. */
function joined(steps: readonly unknown[], schema: Schema): Step[] {
  const all: Step[] = [];
  for (const each of steps) {
    const step = Step.fromJSON(schema, each);
    const both = all.at(-1)?.merge(step);
    if (both) all[all.length - 1] = both;
    else all.push(step);
  }
  return all;
}
