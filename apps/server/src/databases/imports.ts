// Rows out of a CSV file. What becomes of its lines is worked out before (`csvPlan` of
// `@loom/databases`), by the window or for Claude; here it is made, as one act: the
// Database when it is a new one, the Properties and values that are missing, and the rows.
// Taking back an act that made Pages is here as well, since they go into the Trash.

import {
  csvPicks,
  insideOf,
  maxPageTitle,
  pagesUnder,
  type CsvPicks,
  type CsvTarget,
  type CsvValue,
  type databaseContract,
  type Day,
  type LinkTarget,
  type Property,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  asLine,
  csvHeaderKey,
  csvImportOf,
  freeName,
  importableIn,
  newSetup,
  optionNamed,
  planForTable,
  typesFromCsv,
} from "@loom/databases";
import { leafWords, rowsInTable } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { Database } from "../db/database.ts";
import { PageError } from "../pages/page-error.ts";
import type { ChangedBy, Pages, TogetherPages } from "../pages/pages.ts";
import type { Trash } from "../trash/trash.ts";
import { noSuchOption, noSuchProperty } from "./database-table.ts";
import { addOptionTo, addTo, showIn, type Databases } from "./databases.ts";

type Asked<Call extends "import" | "takeBack" | "fromTable"> = z.output<
  NonNullable<(typeof databaseContract)[Call]["~orpc"]["inputSchema"]>
>;
type Into = Asked<"import">["into"];
export type ToImport = Omit<Asked<"import">, "picked" | "into"> & {
  /** `titleName` is what a new one calls the column of its rows' titles. */
  into: Into | (Exclude<Into, { databaseId: string }> & { titleName: string | undefined });
};

/** How many different files a Database remembers. */
const filesRemembered = 50;

export interface ImportsOptions {
  db: Database;
  pages: Pages;
  databases: Databases;
  trash: Trash;
  today: () => Day;
  now: () => number;
}

export class Imports {
  readonly #has: ImportsOptions;

  constructor(has: ImportsOptions) {
    this.#has = has;
  }

  /** What was picked the last time for a file with these names. */
  picks(databaseId: string, header: readonly string[]): CsvPicks | null {
    const kept = this.#has.db.get<{ picks: string }>(
      "SELECT picks FROM import_picks WHERE database_id = ? AND header = ?",
      databaseId,
      csvHeaderKey(header),
    );
    return kept ? (csvPicks.safeParse(JSON.parse(kept.picks)).data ?? null) : null;
  }

  import({ picked, ...asked }: Asked<"import">, by: ChangedBy) {
    return this.#has.pages.together(by, (pages) => {
      const { databaseId, properties } = this.rowsInto(pages, asked);
      if (picked) this.remember(databaseId, picked, properties);
      return { databaseId, changes: pages.changes() };
    });
  }

  /** The same as one of several changes. Answers with the Property each column went to. */
  rowsInto(
    pages: TogetherPages,
    { into, columns, rows }: ToImport,
  ): { databaseId: string; properties: Property[]; rowIds: string[] } {
    const databaseId = "databaseId" in into ? into.databaseId : databaseFor(pages, into);
    const namesIn = columns.map((_, index) => namesOf(rows, index));
    const ids = columns.map((column, index) =>
      "property" in column
        ? there(pages, databaseId, column.property, namesIn[index]!)
        : added(pages, databaseId, column.new, namesIn[index]!),
    );
    if (new Set(ids).size < ids.length) {
      throw new PageError("invalid", () => t("refused.databases.columnsShare"));
    }
    const { views, properties: all } = pages.setup(databaseId);
    const view = ("view" in into && into.view) || (views.length === 1 ? views[0]!.id : undefined);
    const properties = ids.map((id) => all.find((each) => each.id === id)!);
    for (const [index, property] of properties.entries()) {
      if (view && "new" in columns[index]!) showIn(pages, databaseId, view, property);
    }
    const read = properties.map(reader);
    const place = insideOf(this.#has.pages.find(databaseId)!);
    // In their order, by which an ID counts them.
    const positions = pages.onTop(place, rows.length);
    const rowIds = rows.map(({ title, values }, at) => {
      const held: RowValues = {};
      for (const [index, value] of values.entries()) {
        if (value !== null && read[index]) held[properties[index]!.id] = read[index](value);
      }
      const row = {
        ...place,
        title: asLine(title),
        from: null,
        values: held,
        asGiven: true,
        position: positions[at],
      };
      return pages.create(row).id;
    });
    return { databaseId, properties, rowIds };
  }

  /**
   * A Database out of a plain table, inside the Page it stands in, with a View of it in its
   * place. It is called what the heading right over the table says, or else as its Page is.
   */
  fromTable(
    { pageId, at, ...known }: Asked<"fromTable">,
    by: ChangedBy,
  ): { accepted: boolean; changes: number[]; title: string } {
    const { pages: all, today } = this.#has;
    return all.together(by, (pages) => {
      const doc = all.readAt(pageId, known);
      if (!doc) return { accepted: false, changes: [], title: "" };
      const table = at < doc.content.size ? doc.nodeAt(at) : null;
      if (table?.type.name !== "table") {
        throw new PageError("invalid", () => t("refused.pages.unknownChange"));
      }
      const nameOf = (to: LinkTarget) => all.linkName(to);
      const plan = planForTable(rowsInTable(table, nameOf), today());
      const { trouble, misfits, titleName } = plan;
      const refused = plan.rows.length > 0 ? (trouble ?? misfits[0]?.trouble) : undefined;
      if (refused) throw new PageError("invalid", () => refused);
      const page = all.find(pageId)!;
      const over = doc.resolve(at).nodeBefore;
      const heading = over?.type.name === "heading" ? asLine(textOf(over, nameOf)) : "";
      const title = (heading || page.title).slice(0, maxPageTitle);
      const into = { ...insideOf(page), title, titleName };
      const { databaseId } = this.rowsInto(pages, { into, ...csvImportOf(plan) });
      const { id: _id, position: _position, ...view } = pages.setup(databaseId).views[0]!;
      const block = doc.type.schema.nodes["view"]!.create({ database: databaseId, ...view });
      pages.write(pageId, new Transform(doc).replaceWith(at, at + table.nodeSize, block).steps);
      return { accepted: true, changes: pages.changes(), title };
    });
  }

  /** Keeps what was picked. A column whose Property was made goes to that the next time. */
  remember(
    databaseId: string,
    { header, picks }: { header: readonly string[]; picks: CsvPicks },
    properties: readonly Property[],
  ): void {
    const { db, now } = this.#has;
    const made = properties.values();
    const columns = picks.columns?.map((to): CsvTarget =>
      to === null || to === "title" ? to : { property: made.next().value!.id },
    );
    db.write((tx) => {
      tx.run(
        `INSERT INTO import_picks (database_id, header, picks, at) VALUES (?, ?, ?, ?)
         ON CONFLICT (database_id, header) DO UPDATE SET picks = excluded.picks, at = excluded.at`,
        databaseId,
        csvHeaderKey(header),
        JSON.stringify({ ...picks, ...(columns ? { columns } : {}) } satisfies CsvPicks),
        now(),
      );
      tx.run(
        `DELETE FROM import_picks WHERE database_id = ?1 AND header NOT IN (
           SELECT header FROM import_picks WHERE database_id = ?1 ORDER BY at DESC LIMIT ?2)`,
        databaseId,
        filesRemembered,
      );
    });
  }

  /**
   * Takes back what single changes did. With the Pages they made, those go into the Trash,
   * and with them the Properties they needed; where one stays, since it was changed after,
   * so do those.
   */
  takeBack({ changes, withPages, restore }: Asked<"takeBack">, by: ChangedBy) {
    const { db, pages, databases, trash } = this.#has;
    return db.write(() => {
      const made = withPages ? pages.madeBy(changes) : [];
      if (made.length === 0) {
        const back = databases.takeBack(changes, by);
        const rows = trash.list().filter(({ id }) => restore.includes(id));
        for (const { id } of rows) trash.restore(id, by);
        const ids = rows.flatMap((entry) => entry.pages.map((page) => page.id));
        return { ...back, changes: [...back.changes, ...pages.makingOf(ids)], trashed: [] };
      }
      const list = pages.list();
      const isThere = new Set(list.map(({ id }) => id));
      const holding = new Set(list.map(({ parentId }) => parentId));
      const untouched = new Set(
        made.flatMap(({ pageId, changedSince }) => (changedSince ? [] : pageId)),
      );
      const goes = ({ pageId }: (typeof made)[number]) =>
        untouched.has(pageId) &&
        (!holding.has(pageId) || pagesUnder(list, pageId).every(({ id }) => untouched.has(id)));
      const [going, staying] = [made.filter(goes), made.filter((each) => !goes(each))];
      const ids = going.flatMap(({ pageId }) => (isThere.has(pageId) ? pageId : []));
      const trashed = trash.removeMany(ids, { by: by.by });
      const left = staying.flatMap(({ pageId, changedSince }) =>
        isThere.has(pageId)
          ? [
              {
                page: pageId,
                left: [changedSince ? ({ what: "page" } as const) : ({ what: "holds" } as const)],
              },
            ]
          : [],
      );
      if (left.length > 0) return { changes: [], left, trashed };
      const gone = going.map(({ pageId }) => pageId);
      return { ...databases.takeBack(changes, by, gone), trashed };
    });
  }
}

const databaseFor = (
  pages: TogetherPages,
  {
    titleName,
    ...place
  }: Exclude<ToImport["into"], { databaseId: string }> & { titleName?: string | undefined },
): string =>
  pages.create({ ...place, setup: newSetup([], randomUUID, { titleName }), from: null }).id;

const textOf = (line: Node, nameOf: (to: LinkTarget) => string): string =>
  line.textBetween(0, line.content.size, " ", (leaf) => leafWords(leaf, nameOf));

/** The names a column of a Choice, Tags or a Status has, each once, as they come. */
function namesOf(rows: ToImport["rows"], index: number): string[] {
  const names = new Set<string>();
  for (const { values } of rows) {
    const value = values[index];
    if (typeof value === "string") names.add(value);
    else if (Array.isArray(value)) for (const name of value) names.add(name);
  }
  return [...names];
}

/** A Property that is there, with the values it lacks. */
function there(
  pages: TogetherPages,
  databaseId: string,
  id: string,
  names: readonly string[],
): string {
  const property = importableIn(pages.setup(databaseId)).find((each) => each.id === id);
  if (!property) throw noSuchProperty();
  if (property.type === "choice" || property.type === "tags") {
    const lacking = names.filter((name) => !optionNamed(property, name));
    for (const name of lacking) addOptionTo(pages, databaseId, id, { name });
  }
  return id;
}

function added(
  pages: TogetherPages,
  databaseId: string,
  { name, type, look }: Extract<ToImport["columns"][number], { new: unknown }>["new"],
  names: readonly string[],
): string {
  if (!typesFromCsv.includes(type)) {
    throw new PageError("invalid", () => t("refused.databases.columnType"));
  }
  const setup = pages.setup(databaseId);
  const isNamed = type === "choice" || type === "tags";
  const property = addTo(pages, databaseId, {
    name: freeName(asLine(name) || "Column", setup),
    type,
    ...(look && type === "number" ? { look } : {}),
    ...(isNamed ? { options: [] } : {}),
  });
  for (const each of isNamed ? names : []) {
    addOptionTo(pages, databaseId, property.id, { name: each });
  }
  return property.id;
}

/** What a row holds of a value as it is sent: an option by its id. */
function reader(property: Property): (value: CsvValue) => StoredValue {
  const { type } = property;
  if (type !== "choice" && type !== "tags" && type !== "status") return (value) => value;
  const known = new Map<string, string>();
  const idOf = (words: string): string => {
    const id = known.get(words) ?? optionNamed(property, words)?.id;
    if (id === undefined) throw noSuchOption();
    known.set(words, id);
    return id;
  };
  return (value) => {
    const names = [value].flat().map(String);
    return type === "tags" ? names.map(idOf) : idOf(names[0]!);
  };
}
