// A Page as a file of Markdown has it: its title, a row's Properties, a Database's Views
// as tables, then its text. What a link and an Attachment become is for the caller: in an
// export they lead to the files beside it (exported-files.ts), in a copy to Loom
// (copied-page.ts).

import {
  emojiIn,
  linkedFilePath,
  rowsIn,
  type DatabaseSetup,
  type Day,
  type HeldFile,
  type LinesSaid,
  type LinkTarget,
  type Page,
  type RowValues,
  type ViewSettings,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  chartAsTable,
  chartOf,
  conditionsOf,
  figureName,
  groupsFrom,
  groupsOf,
  holdsValues,
  isInLines,
  layoutName,
  propertiesOf,
  rowsAsDrawn,
  rowsOf,
  titleNameOf,
  toldIn,
  totalInFull,
  totalInWords,
  totalsShown,
  viewsOf,
  workTotal,
  workedOut,
  type WorkedOut,
} from "@loom/databases";
import { viewsOfBlock, type ViewAttrs } from "@loom/pages";
import {
  lineOf,
  listOf,
  tableOf,
  title,
  words as plainWords,
  writtenOut,
  type Block,
  type Leading,
} from "@loom/pages/written-out";
import type { Node } from "@tiptap/pm/model";
import { everyDatabase, setupOf, valuesOfRows } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { linkKey, type FilesNow } from "../files/files-now.ts";
import { linkNameIn } from "../pages/link-names.ts";
import { nameOfGone, titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { momentAt } from "../today.ts";
import { valueToRead, type PageOf } from "./row-values.ts";

export interface WritingSource {
  db: Database;
  /**
   * Every Page there is but those in the Trash, also what isn't written: a View shows it,
   * and a Formula can read its title.
   */
  pages: readonly Page[];
  /** The day a View's filter and a Formula go by. */
  today: Day;
}

/** What the text of one Page only refers to. */
export interface Around {
  /** Where the files its text links to are today. */
  files: FilesNow;
  /** Where something of Loom's is for the reader, null when only its name can stand there. */
  addressOf: (to: LinkTarget) => string | null;
  /** Where an Attachment is, null for one that is missing. */
  attachment: (file: HeldFile) => string | null;
}

/** A link's words and address, for the reader of one Page. */
export const linkIn =
  (db: Database, { files, addressOf }: Pick<Around, "files" | "addressOf">) =>
  (to: LinkTarget, words: LinesSaid | null = null): Leading => {
    if (to.kind === "file") {
      return { text: linkedFilePath(files.get(linkKey(to, words)) ?? to), address: null };
    }
    const text = forThePerson(db, () => linkNameIn(db, to, titleInWords) ?? nameOfGone(to.kind));
    return { text, address: addressOf(to) };
  };

/** The blocks of a Page; `doc` is null when Loom can't read its text, and `sheet` leads to its rows for a spreadsheet. */
export function pageWritten(
  { db, pages, today }: WritingSource,
  databaseOf: (id: string) => Worked | null,
  { page, doc, sheet }: { page: Page; doc: Node | null; sheet?: Leading | null },
  around: Around,
): Block[] {
  const link = linkIn(db, around);
  const pageOf: PageOf = (id) => link({ kind: "page", id });
  const said = (write: () => string): string => forThePerson(db, write);

  const emoji = emojiIn(page.icon);
  const icon = emoji === null ? "" : `${emoji} `;
  const blocks: Block[] = [title(icon + said(() => titleInWords(page)))];
  const holder = page.parentId === null ? null : databaseOf(page.parentId);
  if (holder) {
    blocks.push(
      ...forThePerson(db, () => propertiesWritten(holder, page.id, pageOf, around.attachment)),
    );
  }
  if (sheet)
    blocks.push(
      lineOf(
        said(() => t("server.exports.spreadsheet")),
        sheet,
      ),
    );
  const own = page.database ? databaseOf(page.id) : null;
  if (own) {
    const { setup } = own;
    const rows = rowsIn(pages, page);
    blocks.push(
      ...forThePerson(db, () =>
        viewsOf(setup).flatMap((view) => [
          ...(setup.views.length > 1 ? [title(view.name, 2)] : []),
          ...viewWritten(view, { database: own, rows, pageOf, today }),
        ]),
      ),
    );
  }
  const view = (shown: ViewAttrs): Block[] => {
    const viewed = pages.find(({ id }) => id === shown.database);
    const database = viewed && databaseOf(viewed.id);
    if (!database) {
      const name = linkNameIn(db, { kind: "page", id: shown.database });
      return [
        lineOf(
          said(() =>
            name === null
              ? t("server.exports.viewGone")
              : t("server.exports.viewGoneNamed", { database: name }),
          ),
        ),
      ];
    }
    const rows = rowsIn(pages, viewed);
    return [
      lineOf(pageOf(viewed.id)),
      ...forThePerson(db, () =>
        viewsOfBlock(shown).flatMap((each, _, { length }) => [
          ...(length > 1 ? [lineOf(plainWords(each.name ?? layoutName(each.layout)))] : []),
          ...viewWritten(each, { database, rows, pageOf, today, page }),
        ]),
      ),
    ];
  };
  blocks.push(
    ...(doc
      ? writtenOut(doc, { link, attachment: around.attachment, view })
      : [lineOf(said(() => t("server.exports.textMissing")))]),
  );
  return blocks;
}

export type Worked = WorkedOut<DatabaseSetup>;

/** Gives a Database with its Formulas worked out, null for a Page that is none. */
export function databasesIn({ db, pages, today }: WritingSource): (id: string) => Worked | null {
  const known = new Map<string, Worked | null>();
  // Formulas read others too, also those that aren't written.
  let every: ReturnType<typeof everyDatabase> | undefined;
  const held = new Map<string, Map<string, RowValues>>();
  const heldIn = (id: string) => {
    const values =
      held.get(id) ?? new Map(valuesOfRows(db, id).map((row) => [row.page, row.values]));
    held.set(id, values);
    return values;
  };
  return (id) => {
    const found = known.get(id);
    if (found !== undefined) return found;
    const setup = setupOf(db, id);
    let worked: Worked | null = null;
    if (setup) {
      every ??= everyDatabase(db);
      worked = workedOut({
        ...every.find((each) => each.id === id)!,
        setup,
        others: every.filter((each) => each.id !== id),
        valuesOf: (row, of) => heldIn(of).get(row) ?? {},
        pages: () => pages,
        today,
        momentAt,
      });
    }
    known.set(id, worked);
    return worked;
  };
}

/** The Properties of a row that aren't empty, under its title. */
function propertiesWritten(
  database: Worked,
  rowId: string,
  pageOf: PageOf,
  fileAt: Around["attachment"],
): Block[] {
  const facts = propertiesOf(database.setup).flatMap((property) => {
    const value = valueToRead(property, database, rowId, pageOf, fileAt);
    return value.length > 0 ? [{ name: property.name, value }] : [];
  });
  return facts.length > 0 ? [listOf(facts)] : [];
}

/**
 * A View as the table of the rows it shows, in its order, whichever way it shows them in
 * Loom: a Database's own, or one in the text of `page`, which a filter by “this Page” means.
 * A board goes column by column, also those that are folded, and a calendar day by day.
 */
function viewWritten(
  view: ViewSettings,
  {
    database,
    rows,
    pageOf,
    today,
    page,
  }: {
    database: Worked;
    rows: readonly Page[];
    pageOf: PageOf;
    today: Day;
    page?: Page;
  },
): Block[] {
  const { setup, valuesOf } = database;
  const fitting = rowsOf(rows, { setup, view, valuesOf, today, page });
  if (view.layout === "figures") {
    const figures = totalsShown(setup, view).map((total) => ({
      name: figureName(total),
      value: [plainWords(totalInWords(workTotal(fitting, total, database)) || "–")],
    }));
    return [listOf(figures)];
  }
  if (view.layout === "chart") {
    const titleOf = (id: string) => pageOf(id).text;
    const chart = chartOf(fitting, { ...database, view, today, titleOf });
    if (!chart) return [lineOf(t("server.exports.chartEmpty"))];
    const { head, lines } = chartAsTable(chart);
    return [
      ...(chart.refused ? [lineOf(plainWords(chart.refused))] : []),
      ...(lines.length > 0
        ? [
            tableOf(
              head,
              lines.map((cells) => cells.map((cell) => [plainWords(cell)])),
            ),
          ]
        : [lineOf(t("server.exports.noRows"))]),
      ...chart.notes.map((note) => lineOf(plainWords(note))),
    ];
  }
  if (fitting.length === 0) {
    const isFiltered = rows.length > 0 && conditionsOf(setup, view).length > 0;
    return [lineOf(isFiltered ? t("server.exports.noneFits") : t("server.exports.noRows"))];
  }
  const shown = toldIn(setup, view).filter(holdsValues);
  const totals = totalsShown(setup, view);
  const totalled = (some: readonly Page[]): Block[] => {
    const facts = totals.flatMap((total) => {
      const value = totalInWords(workTotal(some, total, database));
      return value ? [{ name: totalInFull(total), value: [plainWords(value)] }] : [];
    });
    return facts.length > 0 ? [listOf(facts)] : [];
  };
  const written = (some: readonly Page[]): Block[] => [
    tableOf(
      [titleNameOf(setup), ...shown.map(({ name }) => name)],
      some.map(({ id }) => [
        [pageOf(id)],
        ...shown.map((property) => valueToRead(property, database, id, pageOf)),
      ]),
    ),
    ...totalled(some),
  ];
  const from = groupsFrom(setup, view);
  if (!isInLines(view.layout) || !from.by) {
    return written(rowsAsDrawn(fitting, { setup, view, valuesOf }));
  }
  const titleOf = (id: string) => pageOf(id).text;
  const groups = groupsOf(fitting, from, { valuesOf, setup, view, titleOf });
  const all = groups.length > 1 ? totalled(fitting) : [];
  return [
    ...groups.flatMap(({ name, rows: its }) => [
      lineOf(plainWords(t("server.exports.group", { group: name, count: its.length }))),
      ...written(its),
    ]),
    ...(all.length > 0 ? [lineOf(t("server.exports.allRows")), ...all] : []),
  ];
}
