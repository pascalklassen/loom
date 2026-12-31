// What an export is made of, one file after the other, each made when it is asked for:
// a Markdown file for a Page, a CSV beside a Database's, and the pictures and files its
// text shows. Where they go, into a folder or a zip file, isn't known here.

import { open } from "node:fs/promises";
import { basename } from "node:path/posix";
import { setImmediate } from "node:timers/promises";
import {
  linkedFilePath,
  rowsIn,
  type DatabaseSetup,
  type Day,
  type FileNow,
  type LinkTarget,
  type Page,
  type RowValues,
  type ViewSettings,
  type LinesSaid,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  titleNameOf,
  conditionsOf,
  groupsFrom,
  groupsOf,
  holdsValues,
  layoutName,
  propertiesOf,
  rowsAsDrawn,
  rowsOf,
  toldIn,
  totalInFull,
  totalInWords,
  chartAsTable,
  chartOf,
  figureName,
  totalsShown,
  viewsOf,
  isInLines,
  workTotal,
  workedOut,
  type WorkedOut,
} from "@loom/databases";
import {
  attachmentOf,
  fileLinksIn,
  viewsOfBlock,
  type FileAttrs,
  type FileLinkIn,
  type ViewAttrs,
} from "@loom/pages";
import {
  lineOf,
  listOf,
  markdownFile,
  tableOf,
  title,
  words as plainWords,
  coverWritten,
  writtenOut,
  type Block,
  type Leading,
} from "@loom/pages/written-out";
import type { Node } from "@tiptap/pm/model";
import type { Attachments } from "../attachments/attachments.ts";
import { everyDatabase, setupOf, valuesOfRows } from "../databases/database-table.ts";
import type { Database } from "../db/database.ts";
import { filesNow, linkKey, type FilesNow } from "../files/files-now.ts";
import { linkNameIn } from "../pages/link-names.ts";
import { nameOfGone, titleInWords } from "../pages/title-in-words.ts";
import { forThePerson } from "../settings/for-the-person.ts";
import { csvOf } from "./csv.ts";
import { fileNameFrom, Names } from "./file-names.ts";
import { addressFrom, filesFolder, type Layout } from "./layout.ts";
import { valueToCount, valueToRead, type PageOf } from "./row-values.ts";

export interface ExportedFile {
  /** From the export's folder on, with `/` between its parts. */
  path: string;
  /** Text, or the bytes of an Attachment, which can be read more than once. */
  content: string | { read: () => AsyncIterable<Uint8Array> };
}

export interface ExportSource {
  /** As it was when the export began (`Database.asOfNow`). */
  db: Database;
  /** What a Page said then; null when Loom can't read it. */
  textOf: (pageId: string) => Node | null;
  /**
   * Every Page there was then but those in the Trash, also what isn't exported: a View
   * shows it, and a Formula can read its title.
   */
  pages: readonly Page[];
  layout: Layout;
  /** The day it began, which a View's filter and a Formula go by. */
  today: Day;
  attachments: Pick<Attachments, "open">;
  /** Where a file is today that a text of this Page links to; null when that can't be known. */
  fileNow: (page: Page, link: FileLinkIn) => Promise<FileNow> | null;
  /** Once it is aborted, no other file comes. */
  signal: AbortSignal;
  told: {
    /** All that belongs to one more Page has come. */
    pageDone: () => void;
    /** Loom doesn't have this Attachment any more. */
    missing: () => void;
    /** Loom can't read the text of the Page with this title. */
    unread: (title: string) => void;
  };
}

/** For so long, over the whole export, git is asked where linked files are. */
const findsFilesForMs = 20_000;

export async function* exportedFiles(source: ExportSource): AsyncGenerator<ExportedFile> {
  const { db, layout, attachments, signal, told } = source;
  const names = new Names();
  /** Where each Attachment lies, by its id and its name; null for one that is missing. */
  const placed = new Map<string, string | null>();
  const filesOf = finder(source.fileNow, signal);
  const databaseOf = databasesIn(source);
  const said = (write: () => string): string => forThePerson(db, write);

  for (const { page, file, table, elsewhere } of layout.pages.values()) {
    // A Page is written in one go, so others get their turn between two.
    await setImmediate();
    signal.throwIfAborted();
    const doc = source.textOf(page.id);
    if (!doc) told.unread(said(() => titleInWords(page)));
    const cover = page.style?.cover?.of;
    const strip = cover?.type === "picture" ? [cover] : [];
    for (const attached of [...strip, ...(doc ? attachmentsOf(doc) : [])]) {
      const which = `${attached.id} ${attached.name}`;
      if (placed.has(which)) continue;
      const found = await attachments.open(attached.id);
      const handle = found && (await open(found.path).catch(() => null));
      if (!handle) {
        placed.set(which, null);
        told.missing();
        continue;
      }
      try {
        const { base, ending } = fileNameFrom(attached.name);
        const path = `${filesFolder}/${names.take(base, [ending])}${ending}`;
        placed.set(which, path);
        const read = () => handle.createReadStream({ start: 0, autoClose: false, signal });
        yield { path, content: { read } };
      } finally {
        await handle.close();
      }
    }
    const today = await filesOf(page, doc ? fileLinksIn(doc) : []);
    signal.throwIfAborted();

    const link = (to: LinkTarget, words: LinesSaid | null): Leading => {
      if (to.kind === "file") {
        return { text: linkedFilePath(today.get(linkKey(to, words)) ?? to), address: null };
      }
      const there = to.kind === "page" ? layout.pages.get(to.id) : undefined;
      if (there)
        return {
          text: said(() => titleInWords(there.page)),
          address: addressFrom(file, there.file),
        };
      return { text: linkNameIn(db, to) ?? said(() => nameOfGone(to.kind)), address: null };
    };
    const pageOf: PageOf = (id) => link({ kind: "page", id }, null);
    const attachment = ({ id, name }: Pick<FileAttrs, "id" | "name">): string | null => {
      const path = placed.get(`${id} ${name}`);
      return path ? addressFrom(file, path) : null;
    };

    const icon = page.icon === null ? "" : `${page.icon} `;
    const blocks: Block[] = [
      ...strip.flatMap((each) => coverWritten(each, attachment(each))),
      title(icon + said(() => titleInWords(page))),
    ];
    const around = page.parentId === null ? null : databaseOf(page.parentId);
    if (around) {
      blocks.push(...forThePerson(db, () => propertiesWritten(around, page.id, pageOf)));
    }
    if (table !== null) {
      const database = databaseOf(page.id)!;
      const { setup } = database;
      const rows = rowsIn(source.pages, page);
      yield { path: table, content: forThePerson(db, () => spreadsheet(database, rows, pageOf)) };
      blocks.push(
        lineOf(
          said(() => t("server.exports.spreadsheet")),
          { text: basename(table), address: addressFrom(file, table) },
        ),
        ...forThePerson(db, () =>
          viewsOf(setup).flatMap((view) => [
            ...(setup.views.length > 1 ? [title(view.name, 2)] : []),
            ...viewWritten(view, { database, rows, pageOf, today: source.today }),
          ]),
        ),
      );
    }
    const view = (shown: ViewAttrs): Block[] => {
      const viewed = source.pages.find(({ id }) => id === shown.database);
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
      const rows = rowsIn(source.pages, viewed);
      return [
        lineOf(pageOf(viewed.id)),
        ...forThePerson(db, () =>
          viewsOfBlock(shown).flatMap((each, _, { length }) => [
            ...(length > 1 ? [lineOf(plainWords(each.name ?? layoutName(each.layout)))] : []),
            ...viewWritten(each, { database, rows, pageOf, today: source.today, page }),
          ]),
        ),
      ];
    };
    blocks.push(
      ...(doc
        ? writtenOut(doc, { link, attachment, view })
        : [lineOf(said(() => t("server.exports.textMissing")))]),
    );
    if (elsewhere.length > 0) {
      const inside = elsewhere.flatMap((each) => [", ", pageOf(each.id)]).slice(1);
      blocks.push(
        lineOf(
          said(() => t("server.exports.inside")),
          ...inside,
        ),
      );
    }
    yield { path: file, content: markdownFile(blocks) };
    told.pageDone();
  }
}

type Worked = WorkedOut<DatabaseSetup>;

/** Gives a Database with its Formulas worked out, null for a Page that is none. */
function databasesIn({ db, pages, today }: ExportSource): (id: string) => Worked | null {
  const known = new Map<string, Worked | null>();
  // Formulas read others too, also those that aren't exported.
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
      });
    }
    known.set(id, worked);
    return worked;
  };
}

/** The Properties of a row that aren't empty, under its title. */
function propertiesWritten(database: Worked, rowId: string, pageOf: PageOf): Block[] {
  const facts = propertiesOf(database.setup).flatMap((property) => {
    const value = valueToRead(property, database, rowId, pageOf);
    return value.length > 0 ? [{ name: property.name, value }] : [];
  });
  return facts.length > 0 ? [listOf(facts)] : [];
}

/** All rows with all they hold, in the order they were put in by hand. */
const spreadsheet = (database: Worked, rows: readonly Page[], pageOf: PageOf): string => {
  const properties = propertiesOf(database.setup).filter(holdsValues);
  return csvOf([
    [titleNameOf(database.setup), ...properties.map(({ name }) => name)],
    ...rows.map((row) => [
      titleInWords(row),
      ...properties.map((property) => valueToCount(property, database, row.id, pageOf)),
    ]),
  ]);
};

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

function attachmentsOf(doc: Node): FileAttrs[] {
  const found: FileAttrs[] = [];
  doc.descendants((node) => {
    const file = attachmentOf(node);
    if (file) found.push(file);
  });
  return found;
}

/** Says where linked files are today, until all the asking took too long or is over. */
function finder(fileNow: ExportSource["fileNow"], signal: AbortSignal) {
  let left = findsFilesForMs;
  return async (page: Page, links: readonly FileLinkIn[]): Promise<FilesNow> => {
    const began = performance.now();
    const found = await filesNow(links, (link) => fileNow(page, link), { forMs: left, signal });
    left -= performance.now() - began;
    return found;
  };
}
