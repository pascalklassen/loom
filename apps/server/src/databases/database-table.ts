// Databases as loom.db keeps them: their Properties, their Views and what their
// rows hold. Only `Pages` writes here, in the transaction that keeps the change
// itself, its history and Search's index (src/pages/pages.ts).

import { isDeepStrictEqual } from "node:util";
import {
  plainTitleName,
  titleColumn,
  maxOptions,
  pageTitle,
  type ButtonSet,
  type DatabaseSetup,
  type Option,
  type Page,
  type Property,
  type PropertyKind,
  type PropertyType,
  type RowValues,
  type SetupEdit,
  type StoredValue,
  type ValuesOfRow,
  type View,
  type ViewSettings,
  type Day,
  type HeldFile,
  type Rule,
} from "@loom/contract";
import {
  formulasAmong,
  freeName,
  freeOptionName,
  freeViewName,
  isStamp,
  plansDays,
  hasOptions,
  takesColours,
  isLastOfPart,
  isMirror,
  kindOf,
  kindTrouble,
  namesKept,
  limitTrouble,
  filesHeld,
  listIn,
  nameTrouble,
  optionTrouble,
  otherSidesOf,
  plainView,
  repeatOf,
  ruleTrouble,
  setTrouble,
  tidyRules,
  todayWhenTrouble,
  waitsTrouble,
  staysAsItIs,
  takesFill,
  typeTrouble,
  viewNameTrouble,
  viewTrouble,
  withoutGone,
  valueInWords,
  valueToEdit,
  withGives,
  withRepeat,
  type NamedDatabase,
} from "@loom/databases";
import { formats, t, writingLike } from "@loom/language";
import { refuseNotesDay } from "../daily-notes/daily-table.ts";
import type { WriteTransaction } from "../db/database.ts";
import { PageError, refuseFor } from "../pages/page-error.ts";
import {
  dropLostProperties,
  pageInTrash,
  propertyInTrash,
  putInTrash,
  takeFromTrash,
  type Deletion,
} from "../trash/trash-table.ts";

export type Reader = Pick<WriteTransaction, "all" | "get">;

/** Whether a row of `pages` is a Database; the query calls the table by that name. */
export const pageIsDatabase = "pages.id IN (SELECT page_id FROM databases)";

interface PropertyRow {
  id: string;
  database_id: string;
  position: number;
  name: string;
  type: Property["type"];
  setup: string;
  taken_back: number;
  /** 1 while it is in the Trash. */
  deleted: number;
}
const propertyColumns = `properties.*, ${propertyInTrash} AS deleted`;

const propertyFrom = ({ id, position, name, type, setup, deleted }: PropertyRow): Property => ({
  ...(JSON.parse(setup) as object),
  id,
  position,
  name,
  type,
  deleted: deleted === 1,
});

interface ViewRow {
  id: string;
  position: number;
  name: string;
  setup: string;
}

/** What of a View is JSON; those made by an older Loom lack what came since. */
type ViewSetup = Omit<View, "id" | "position" | "name">;
const viewFrom = ({ id, position, name, setup }: ViewRow): View => ({
  ...plainView,
  ...(JSON.parse(setup) as Partial<ViewSettings> & Pick<View, "shown">),
  id,
  position,
  name,
});

/** What a Database has beside its Properties and Views, as JSON: a further setting needs no column. */
type OwnSetup = Omit<DatabaseSetup, "properties" | "views">;

// -- reading

/** How a Database is set up, with its Properties in the Trash; null for any other Page. */
export function setupOf(db: Reader, databaseId: string): DatabaseSetup | null {
  const own = db.get<{ setup: string }>(
    "SELECT setup FROM databases WHERE page_id = ?",
    databaseId,
  );
  if (!own) return null;
  const { dueDate, ...others } = JSON.parse(own.setup) as OwnSetup;
  const properties = db
    .all<PropertyRow>(
      `SELECT ${propertyColumns} FROM properties
       WHERE database_id = ? AND taken_back = 0 ORDER BY position, id`,
      databaseId,
    )
    .map(propertyFrom);
  const there = new Set(properties.map(({ id }) => id));
  for (const property of properties) {
    property.sets &&= property.sets.filter((set) => there.has(set.property));
    const { todayWhen } = property;
    if (todayWhen) todayWhen.changed = todayWhen.changed.filter((id) => there.has(id));
    for (const rule of property.rules ?? []) {
      rule.sets = rule.sets.filter((set) => there.has(set.property));
    }
  }
  const views = db
    .all<ViewRow>("SELECT * FROM views WHERE database_id = ? ORDER BY position, id", databaseId)
    .map(viewFrom)
    // One that was taken back keeps its place for the Redo.
    .map((view) => withoutGone(view, there));
  return {
    ...others,
    ...(dueDate !== undefined && there.has(dueDate) ? { dueDate } : {}),
    properties,
    views,
  };
}

/** The Status of each Database that has one, but for those in the Trash. */
export const statusesOf = (db: Reader): { databaseId: string; status: Property }[] =>
  db
    .all<PropertyRow>(
      `SELECT ${propertyColumns} FROM properties
       WHERE type = 'status' AND taken_back = 0 AND NOT ${propertyInTrash} ORDER BY database_id`,
    )
    .map((row) => ({ databaseId: row.database_id, status: propertyFrom(row) }));

/** Every Database there is, those in the Trash too: a Formula can lead to any of them. */
export function everyDatabase(db: Reader): NamedDatabase[] {
  const properties = Map.groupBy(
    db.all<PropertyRow>(
      `SELECT ${propertyColumns} FROM properties WHERE taken_back = 0 ORDER BY position, id`,
    ),
    ({ database_id }) => database_id,
  );
  return db
    .all<{
      id: string;
      title: string;
      template: string | null;
      deleted: number;
      title_name: string | null;
    }>(
      `SELECT id, title, template, ${pageInTrash} AS deleted,
         (SELECT setup ->> 'titleName' FROM databases WHERE page_id = pages.id) AS title_name
       FROM pages WHERE ${pageIsDatabase} ORDER BY created_at, rowid`,
    )
    .map(({ id, title, template, deleted, title_name }) => ({
      id,
      template: template ?? undefined,
      name: pageTitle({ title }),
      deleted: deleted === 1,
      titleName: title_name ?? undefined,
      properties: (properties.get(id) ?? []).map(propertyFrom),
    }));
}

/** The same, with these Properties as those of one of them. */
const databasesWith = (
  db: Reader,
  id: string,
  { properties }: Pick<DatabaseSetup, "properties">,
): NamedDatabase[] =>
  everyDatabase(db).map((each) => (each.id === id ? { ...each, properties } : each));

/** A setup with what each of its Formulas gives, for whoever asks what a View can ask. */
export const givesIn = (db: Reader, id: string, setup: DatabaseSetup): DatabaseSetup =>
  setup.properties.some(({ type }) => type === "formula")
    ? withGives(setup, formulasAmong(databasesWith(db, id, setup)))
    : setup;

/** Whether one of its Properties has days that can be due and reminded of, a Formula's too. */
function plansDayIn(db: Reader, id: string, setup: DatabaseSetup, propertyId: string): boolean {
  const property = givesIn(db, id, setup).properties.find((each) => each.id === propertyId);
  return property !== undefined && plansDays(property);
}

/** A Property, and the Database it is one of; also one that was taken back. */
export function propertyOf(
  db: Reader,
  propertyId: string,
): { property: Property; databaseId: string; takenBack: boolean } | undefined {
  const row = db.get<PropertyRow>(
    `SELECT ${propertyColumns} FROM properties WHERE id = ?`,
    propertyId,
  );
  return (
    row && {
      property: propertyFrom(row),
      databaseId: row.database_id,
      takenBack: row.taken_back === 1,
    }
  );
}

/** What a View is called; "" for one that is gone. */
export const viewNamed = (db: Reader, viewId: string): string =>
  db.get<{ name: string }>("SELECT name FROM views WHERE id = ?", viewId)?.name ?? "";

/** The Views that a Custom block draws, the oldest Database's first. */
export const viewsDrawnBy = (
  db: Reader,
  blockId: string,
): { databaseId: string; viewId: string }[] =>
  db.all<{ databaseId: string; viewId: string }>(
    `SELECT views.database_id AS databaseId, views.id AS viewId
     FROM views JOIN pages ON pages.id = views.database_id
     WHERE views.setup ->> 'block' = ? AND views.setup ->> 'layout' = 'custom' AND NOT ${pageInTrash}
     ORDER BY pages.created_at, pages.rowid, views.position, views.id`,
    blockId,
  );

/** What Pages hold for the Properties of the Database they are in now, but for those in the Trash. */
const held = `property_values
  JOIN pages ON pages.id = property_values.page_id
  JOIN properties ON properties.id = property_values.property_id
    AND properties.database_id = pages.parent_id AND properties.taken_back = 0
    AND NOT ${propertyInTrash}`;

/** The next number of an ID, which no row ever had, nor one that is gone for good by now. */
export const nextId = (db: Reader, propertyId: string): number =>
  (db.get<{ last: number }>("SELECT last FROM last_ids WHERE property_id = ?", propertyId)?.last ??
    0) + 1;

/** What a row holds; nothing for a Page that is none. */
export function valuesOf(db: Reader, pageId: string): RowValues {
  const rows = db.all<{ id: string; value: string }>(
    `SELECT properties.id, value FROM ${held} WHERE property_values.page_id = ?`,
    pageId,
  );
  return Object.fromEntries(rows.map(({ id, value }) => [id, JSON.parse(value) as StoredValue]));
}

/** Whether two Pages are rows of the same Database. */
export const areRowsTogether = (db: Reader, one: string, other: string): boolean =>
  db.get(
    `SELECT 1 FROM pages JOIN pages AS other ON other.parent_id = pages.parent_id
     WHERE pages.id = ? AND other.id = ? AND pages.parent_id IN (SELECT page_id FROM databases)`,
    one,
    other,
  ) !== undefined;

/** What all rows of a Database hold, and its Templates, but for those that hold nothing; those in the Trash too. */
export function valuesOfRows(db: Reader, databaseId: string): ValuesOfRow[] {
  return db
    .all<{ page: string; held: string }>(
      `SELECT pages.id AS page, json_group_object(properties.id, json(value)) AS held
       FROM ${held} WHERE pages.parent_id = ? GROUP BY pages.id`,
      databaseId,
    )
    .map((row) => ({ page: row.page, values: JSON.parse(row.held) as RowValues }));
}

/** As the index `dates_with_times` has it: a Date that says more than a day. */
const saysMore = `value GLOB '"[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9][T /]*'`;
const datesWithTimes = `properties JOIN property_values ON property_values.property_id = properties.id
  AND ${saysMore} AND value >= ?
  WHERE properties.type = 'date' AND properties.taken_back = 0`;
/** The first text of a value that begins on this day. */
const fromDay = (day: Day) => `"${day}`;

/** The Databases whose Dates have a time, an end or a reminder of their own, from this day on. */
export const databasesWithTimes = (db: Reader, day: Day): string[] =>
  db
    .all<{ id: string }>(
      `SELECT DISTINCT properties.database_id AS id FROM ${datesWithTimes}`,
      fromDay(day),
    )
    .map(({ id }) => id);

/** The rows of one that have such a Date, with all that they hold. */
export const rowsWithTimes = (db: Reader, databaseId: string, day: Day): ValuesOfRow[] =>
  db
    .all<{ page: string }>(
      `SELECT DISTINCT property_values.page_id AS page FROM ${datesWithTimes}
       AND properties.database_id = ?`,
      fromDay(day),
      databaseId,
    )
    .map(({ page }) => ({ page, values: valuesOf(db, page) }));

/** All that a Page has values for, also where they aren't shown, by the Property's id. */
export function valuesKept(db: Reader, pageId: string): Map<string, StoredValue> {
  return new Map(
    db
      .all<{ property_id: string; value: string }>(
        "SELECT property_id, value FROM property_values WHERE page_id = ?",
        pageId,
      )
      .map((row) => [row.property_id, JSON.parse(row.value) as StoredValue]),
  );
}

/** The Properties in the Trash, each with how many rows hold something for it. */
export function propertiesInTrash(
  db: Reader,
): Map<string, { name: string; type: Property["type"]; databaseId: string; values: number }> {
  const rows = db.all<{
    id: string;
    name: string;
    type: Property["type"];
    databaseId: string;
    held: number;
  }>(
    `SELECT id, name, type, database_id AS databaseId,
       (SELECT count(*) FROM property_values JOIN pages ON pages.id = page_id
        WHERE property_id = properties.id AND pages.parent_id = database_id
          AND ${isRow}) AS held
     FROM properties WHERE ${propertyInTrash}`,
  );
  return new Map(rows.map(({ id, held: values, ...row }) => [id, { ...row, values }]));
}

/** The value itself, also where it isn't shown: of a Page that was moved out, or for a Property taken back. */
export function valueOf(db: Reader, pageId: string, propertyId: string): StoredValue | null {
  const row = db.get<{ value: string }>(
    "SELECT value FROM property_values WHERE page_id = ? AND property_id = ?",
    pageId,
    propertyId,
  );
  return row ? (JSON.parse(row.value) as StoredValue) : null;
}

/** The Pages that hold something for a Property, or this one of its options. */
export function pagesWithValue(db: Reader, propertyId: string, optionId = ""): string[] {
  return db
    .all<{ page_id: string }>(
      "SELECT page_id FROM property_values WHERE property_id = ? AND instr(value, ?) > 0",
      propertyId,
      optionId,
    )
    .map(({ page_id }) => page_id);
}

/**
 * The Pages whose text may name one of these Properties or options, but for those in the
 * Trash. Only a change since the first of them came can have put its name there, so no
 * text is read for it, however many there are.
 */
export function pagesNaming(db: Reader, ids: readonly string[]): string[] {
  const all = JSON.stringify(ids);
  const first = db.get<{ id: number | null }>(
    `SELECT min(id) AS id FROM page_changes
     WHERE page_id IN (SELECT page_id FROM databases) AND edit ->> 'type' = 'setup'
       AND edit ->> 'field' = 'there' AND edit ->> 'id' IN (SELECT value FROM json_each(?))`,
    all,
  );
  return db
    .all<{ id: string }>(
      `SELECT id FROM pages WHERE NOT ${pageInTrash} AND id IN (
         SELECT page_id FROM page_changes
         WHERE id > ? AND edit ->> 'type' IN ('made', 'steps')
           AND EXISTS (SELECT 1 FROM json_each(?) WHERE instr(edit, value) > 0))`,
      first?.id ?? 0,
      all,
    )
    .map(({ id }) => id);
}

/** Of the Pages directly in a Database, whether one is a row of it and no Template. */
const isRow = "pages.template IS NOT pages.id";

/** Whether this is one of a Database's Templates, and not in the Trash. */
export const isTemplateOf = (db: Reader, pageId: string, databaseId: string): boolean =>
  db.get(
    `SELECT 1 FROM pages WHERE id = ? AND parent_id = ? AND NOT ${isRow} AND NOT ${pageInTrash}`,
    pageId,
    databaseId,
  ) !== undefined;

/**
 * What each row of a Database holds for one of its Properties, but for those in the Trash.
 * Its Templates too, which are no rows to whoever counts them.
 */
export function rowsHolding(
  db: Reader,
  databaseId: string,
  propertyId: string,
  /** Oldest first, instead of as they stand. */
  { byAge = false }: { byAge?: boolean } = {},
): { page: string; isTemplate: boolean; value: StoredValue | null }[] {
  return db
    .all<{ page: string; is_row: number; value: string | null }>(
      `SELECT pages.id AS page, ${isRow} AS is_row, value FROM pages
       LEFT JOIN property_values ON page_id = pages.id AND property_id = ?
       WHERE pages.parent_id = ? AND NOT ${pageInTrash}
       ORDER BY ${byAge ? "pages.created_at, " : ""}pages.position`,
      propertyId,
      databaseId,
    )
    .map(({ page, is_row: is, value }) => ({
      page,
      isTemplate: is === 0,
      value: value === null ? null : (JSON.parse(value) as StoredValue),
    }));
}

/** The same of the Pages that hold something for it unseen: rows in the Trash, and those moved elsewhere. */
export const rowsAway = (
  db: Reader,
  databaseId: string,
  propertyId: string,
): { page: string; isTemplate: boolean; value: StoredValue }[] =>
  db
    .all<{ page: string; is_row: number; value: string }>(
      `SELECT page_id AS page, ${isRow} AS is_row, value FROM property_values JOIN pages ON pages.id = page_id
       WHERE property_id = ? AND (parent_id IS NOT ? OR ${pageInTrash}) ORDER BY position`,
      propertyId,
      databaseId,
    )
    .map(({ page, is_row: is, value }) => ({
      page,
      isTemplate: is === 0,
      value: JSON.parse(value) as StoredValue,
    }));

/** The Pages a row links to by its Properties, each once. */
export function pagesHeld(db: Reader, pageId: string): string[] {
  const lists = db.all<{ value: string }>(
    `SELECT value FROM ${held} WHERE property_values.page_id = ? AND type = 'pages'`,
    pageId,
  );
  return [...new Set(lists.flatMap(({ value }) => listIn(JSON.parse(value) as StoredValue)))];
}

/** The files a row holds by its Properties, each once. */
export function filesOfRow(db: Reader, pageId: string): HeldFile[] {
  const lists = db.all<{ value: string }>(
    `SELECT value FROM ${held} WHERE property_values.page_id = ? AND type = 'files'
     ORDER BY properties.position, properties.id`,
    pageId,
  );
  const files = lists.flatMap(({ value }) => filesHeld(JSON.parse(value) as StoredValue));
  return [...new Map(files.map((file) => [file.id, file])).values()];
}

/**
 * Whether a row can link to Pages by a Property: they are there, in the Database it is
 * limited to, and in no Template but the one the row is in or is itself.
 */
export function linkTrouble(
  db: Reader,
  { linksTo }: Pick<Property, "linksTo">,
  pageIds: readonly string[],
  { template: own }: Pick<Page, "template">,
): PageError | null {
  for (const id of pageIds) {
    const page = db.get<{ parent_id: string | null; template: string | null }>(
      `SELECT parent_id, template FROM pages WHERE id = ? AND NOT ${pageInTrash}`,
      id,
    );
    if (!page) return new PageError("not-found", () => t("refused.pages.gone"));
    if (linksTo !== undefined && page.parent_id !== linksTo) {
      return new PageError("invalid", () => t("refused.databases.onlyItsRows"));
    }
    if (page.template !== null && page.template !== own) {
      return new PageError("invalid", () => t("refused.databases.inTemplate"));
    }
  }
  return null;
}

/**
 * What a row holds as Search finds it, a line for each value: as it is shown,
 * days whole. A tick isn't found, and a link by its Page's title, which is looked
 * up as Search runs (`SearchIndex.#linkingBy`). `typed` adds what the person may type for it
 * instead: "1200" for "1,200", and "1.200", whichever way they have numbers and dates written.
 */
export function valuesToFind(db: Reader, pageId: string, { typed }: { typed: boolean }): string[] {
  return db
    .all<{ value: string; type: Property["type"]; setup: string }>(
      `SELECT value, type, properties.setup FROM ${held} WHERE property_values.page_id = ?
       ORDER BY properties.position, properties.id`,
      pageId,
    )
    .flatMap(({ value: json, type, setup }) => {
      const value = JSON.parse(json) as StoredValue;
      if (type === "checkbox" || type === "pages") return [];
      const property = { ...(JSON.parse(setup) as Pick<Property, "options">), type };
      const shown = valueInWords(property, value);
      if (shown === "") return [];
      if (!typed) return [shown];
      const ways = formats.flatMap((way) =>
        writingLike(way, () => [valueInWords(property, value), valueToEdit(property, value)]),
      );
      return [...new Set([shown, ...ways])];
    });
}

// -- writing

/** A setting to change, by what it is to be. */
export type SetupChange = SetupEdit extends infer Edit
  ? Edit extends SetupEdit
    ? Omit<Edit, "before">
    : never
  : never;

/**
 * Changes one setting of the Database `pageId`, and answers with the change as it
 * is kept. A name that is taken, or that a name can't be, is refused here,
 * whoever gives it. `deletion` says who changes it, for the Trash.
 */
export function changeSetup(
  tx: WriteTransaction,
  pageId: string,
  change: SetupChange,
  deletion: Deletion,
): SetupEdit {
  const setup = setupOf(tx, pageId);
  if (change.of === "database" && change.field === "everyTemplate") {
    if (!setup) throw notADatabase();
    const { properties: _p, views: _v, everyTemplate = null, ...own } = setup;
    writeOwnSetup(tx, pageId, { ...own, everyTemplate: change.to ?? undefined });
    return { ...change, before: everyTemplate };
  }
  if (change.of === "database" && change.field === "dueDate") {
    if (!setup) throw notADatabase();
    if (change.to !== null) {
      const date = setup.properties.find(({ id, deleted }) => id === change.to && !deleted);
      if (!date) throw noSuchProperty();
      if (!plansDayIn(tx, pageId, setup, date.id)) {
        throw new PageError("invalid", () => t("refused.databases.dueDateType"));
      }
    }
    const { properties: _p, views: _v, dueDate = null, ...own } = setup;
    writeOwnSetup(tx, pageId, { ...own, dueDate: change.to ?? undefined });
    return { ...change, before: dueDate };
  }
  if (change.of === "database" && change.field === "titleName") {
    if (!setup) throw notADatabase();
    const { properties: _p, views: _v, titleName = null, ...own } = setup;
    refuseFor(() => nameTrouble(change.to ?? plainTitleName, setup, titleColumn));
    writeOwnSetup(tx, pageId, { ...own, titleName: change.to ?? undefined });
    return { ...change, before: titleName };
  }
  if (change.of === "database" && change.field === "quickEntry") {
    if (!setup) throw notADatabase();
    const { properties: _p, views: _v, quickEntry = null, ...own } = setup;
    writeOwnSetup(tx, pageId, { ...own, quickEntry: change.to ?? undefined });
    return { ...change, before: quickEntry };
  }
  if (change.of === "database" && change.field === "waits") {
    if (!setup) throw notADatabase();
    const { properties: _p, views: _v, waits = null, ...own } = setup;
    const { to } = change;
    refuseFor(() => to && waitsTrouble(setup, pageId, to));
    writeOwnSetup(tx, pageId, { ...own, waits: to ?? undefined });
    return { ...change, before: waits };
  }
  if (change.of === "template") {
    if (!setup) throw notADatabase();
    const before = repeatOf(setup, change.id);
    const { properties: _p, views: _v, ...own } = withRepeat(setup, change.id, change.to);
    writeOwnSetup(tx, pageId, own);
    return { ...change, before };
  }
  if (change.of === "database") {
    if (change.to === null) {
      if (!setup) throw notADatabase();
      // One in the Trash would go for good.
      if (setup.properties.length > 0) {
        throw new PageError("conflict", () => t("refused.databases.hasProperties"));
      }
      if (tx.get("SELECT 1 FROM pages WHERE parent_id = ? AND template = id", pageId)) {
        throw new PageError("conflict", () => t("refused.databases.hasTemplates"));
      }
      tx.run("DELETE FROM databases WHERE page_id = ?", pageId);
    } else {
      if (setup) throw new PageError("conflict", () => t("refused.databases.already"));
      putSetup(tx, pageId, change.to);
    }
    return { ...change, before: setup };
  }
  if (!setup) throw notADatabase();
  if (change.of === "view") return changeView(tx, pageId, setup, change);
  if (change.of === "option") return changeOption(tx, setup, change);
  return changeProperty(tx, pageId, setup, change, deletion);
}

/** The same for one of the Database's Properties. */
function changeProperty(
  tx: WriteTransaction,
  databaseId: string,
  setup: DatabaseSetup,
  change: Extract<SetupChange, { of: "property" }>,
  deletion: Deletion,
): SetupEdit {
  const { properties } = setup;
  const before = properties.find(({ id }) => id === change.id) ?? null;
  const entry = { kind: "property", id: change.id } as const;
  const goes =
    (change.field === "deleted" && change.to) ||
    (change.field === "there" && !change.to) ||
    (change.field === "type" && change.to.type !== "date");
  if (goes) refuseNotesDay(tx, change.id);
  const refuseSecondStatus = (type: Property["type"]) => {
    if (typeTrouble(type, properties) !== null) throw new PageError("conflict", oneStatus);
  };
  if (change.field === "there") {
    if (!change.to) {
      takeFromTrash(tx, change.id);
      tx.run("UPDATE properties SET taken_back = 1 WHERE id = ?", change.id);
      return { ...change, before };
    }
    // One that goes into the Trash at once takes no name from others, nor is it their Status.
    const { deleted } = change.to;
    if (!deleted) refuseSecondStatus(change.to.type);
    const name = deleted ? change.to.name : freeName(change.to.name, setup);
    // One that was taken back comes as it was, though what it reads may be gone since.
    const isBack = tx.get("SELECT 1 FROM properties WHERE id = ?", change.id) !== undefined;
    const kept = isBack ? {} : lineToKeep(tx, databaseId, setup, change.to);
    if (!isBack) {
      refuseSets(setup, change.to);
      refuseRules(setup, change.to, change.to.rules ?? []);
      if (change.to.fill && !takesFill(change.to)) throw cantFill();
      refuseOtherSide(tx, databaseId, change.to);
    }
    const to = { ...change.to, name, ...kept };
    putProperty(tx, databaseId, to);
    if (change.copies) copyValues(tx, change.copies, change.id);
    if (deleted) putInTrash(tx, entry, deletion);
    return { ...change, to, before };
  }
  if (!before) throw noSuchProperty();
  if (change.field === "deleted") {
    if (change.to === before.deleted) return { ...change, before: before.deleted };
    if (change.to) putInTrash(tx, entry, deletion);
    else {
      refuseSecondStatus(before.type);
      takeFromTrash(tx, change.id);
      const name = freeName(before.name, setup);
      tx.run("UPDATE properties SET name = ? WHERE id = ?", name, change.id);
    }
    return { ...change, before: before.deleted };
  }
  if (before.deleted) throw noSuchProperty();
  switch (change.field) {
    case "name": {
      refuseFor(() => nameTrouble(change.to, setup, change.id));
      tx.run("UPDATE properties SET name = ? WHERE id = ?", change.to, change.id);
      writeSetup(tx, { ...before, was: namesKept(before, change.to) });
      return { ...change, before: before.name };
    }
    case "type": {
      if (kindTrouble(before, change.to.type, properties) !== null) {
        const stays = staysAsItWas(before.type, change.to.type);
        throw stays ? new PageError("invalid", stays) : new PageError("conflict", oneStatus);
      }
      const { type, ...rest } = change.to;
      tx.run(
        "UPDATE properties SET type = ?, setup = ? WHERE id = ?",
        type,
        JSON.stringify({
          ...(rest satisfies Omit<PropertyKind, "type">),
          ...(before.hidden ? { hidden: true } : {}),
          ...(before.was ? { was: before.was } : {}),
        }),
        change.id,
      );
      return { ...change, before: kindOf(before) };
    }
    case "hidden":
      writeSetup(tx, { ...before, hidden: change.to || undefined });
      return { ...change, before: before.hidden ?? false };
    case "look":
      refuseLook(before);
      writeSetup(tx, { ...before, look: change.to ?? undefined });
      return { ...change, before: before.look ?? null };
    case "decimals":
      refuseLook(before);
      writeSetup(tx, { ...before, decimals: change.to ?? undefined });
      return { ...change, before: before.decimals ?? null };
    case "prefix":
      if (before.type !== "id") {
        throw new PageError("invalid", () => t("refused.databases.prefixType"));
      }
      writeSetup(tx, { ...before, prefix: change.to ?? undefined });
      return { ...change, before: before.prefix ?? null };
    case "bar":
      refuseLook(before);
      writeSetup(tx, { ...before, bar: change.to ?? undefined });
      return { ...change, before: before.bar ?? null };
  }
  if (change.field === "formula") {
    const kept = lineToKeep(tx, databaseId, setup, { ...before, formula: change.to });
    writeSetup(tx, { ...before, ...kept });
    return { ...change, to: kept.formula ?? change.to, before: before.formula ?? "" };
  }
  if (change.field === "sets") {
    refuseSets(setup, { ...before, sets: change.to }, before.sets);
    writeSetup(tx, { ...before, sets: change.to });
    return { ...change, before: before.sets ?? [] };
  }
  if (change.field === "remind") {
    if (change.to.length > 0 && !plansDayIn(tx, databaseId, setup, before.id)) {
      throw new PageError("invalid", () => t("refused.databases.remindType"));
    }
    if (before.type === "formula" && change.to.some((each) => "minutes" in each)) {
      throw new PageError("invalid", () => t("refused.databases.remindMinutes"));
    }
    writeSetup(tx, { ...before, remind: change.to.length > 0 ? change.to : undefined });
    return { ...change, before: before.remind ?? [] };
  }
  if (change.field === "todayWhen") {
    refuseFor(() => change.to && todayWhenTrouble(setup, before, change.to));
    writeSetup(tx, { ...before, todayWhen: change.to ?? undefined });
    return { ...change, before: before.todayWhen ?? null };
  }
  if (change.field === "rules") {
    const had = before.rules ?? [];
    refuseRules(setup, before, change.to, had);
    writeSetup(tx, { ...before, rules: change.to.length > 0 ? change.to : undefined });
    return { ...change, before: had };
  }
  if (change.field === "fill") {
    if (change.to && !takesFill(before)) throw cantFill();
    writeSetup(tx, { ...before, fill: change.to ?? undefined });
    return { ...change, before: before.fill ?? null };
  }
  if (before.type !== "pages") {
    throw new PageError("invalid", () => t("refused.databases.limitType"));
  }
  if (isMirror(before)) {
    throw new PageError("invalid", () => t("refused.databases.otherSideLimit"));
  }
  if (change.field === "linksTo") {
    const linksTo = change.to ?? undefined;
    const [other] = linksTo === before.linksTo ? [] : otherSidesIn(tx, before.id);
    if (other) {
      const { name } = other.property;
      throw new PageError("conflict", () =>
        t("refused.databases.hasOtherSide", { property: name }),
      );
    }
    if (linksTo) refuseLimit(tx, databaseId, before, { linksTo });
    writeSetup(tx, { ...before, linksTo });
    return { ...change, before: before.linksTo ?? null };
  }
  if (change.field === "sprints") {
    if (change.to !== null) refuseSprints(tx, before, change.to);
    writeSetup(tx, { ...before, sprints: change.to ?? undefined });
    return { ...change, before: before.sprints ?? null };
  }
  if (change.to) refuseLimit(tx, databaseId, before, { single: true });
  writeSetup(tx, { ...before, single: change.to || undefined });
  return { ...change, before: before.single ?? false };
}

/** Refuses a Date by which the rows that a Property links to can't be sprints. */
function refuseSprints(db: Reader, { linksTo }: Pick<Property, "linksTo">, dateId: string): void {
  const date = propertyOf(db, dateId);
  const isThere = date && !date.property.deleted && date.databaseId === linksTo;
  if (!isThere || date.property.type !== "date") {
    throw new PageError("invalid", () => t("refused.databases.sprintsDate"));
  }
}

const cantFill = () => new PageError("invalid", () => t("refused.databases.fillType"));

/** The other sides that a Property has, in whichever Database: one at most, but for one that came back. */
export const otherSidesIn = (db: Reader, propertyId: string) =>
  otherSidesOf(everyDatabase(db), propertyId);

/**
 * The Property that one is the other side of, with the Database it is in; undefined while
 * that is in the Trash, or links elsewhere by now.
 */
export function linkBehind(
  db: Reader,
  databaseId: string,
  { mirrors }: Pick<Property, "mirrors">,
): { property: Property; databaseId: string } | undefined {
  const found = mirrors === undefined ? undefined : propertyOf(db, mirrors);
  const isIt =
    found && !found.takenBack && !found.property.deleted && found.property.linksTo === databaseId;
  return isIt && !isMirror(found.property) ? found : undefined;
}

/** Throws why a new Property can't be the other side of what it names, if it names anything. */
function refuseOtherSide(tx: Reader, databaseId: string, property: Property): void {
  if (!isMirror(property)) return;
  const behind = linkBehind(tx, databaseId, property);
  if (!behind || property.type !== "pages" || property.linksTo !== behind.databaseId) {
    throw new PageError("invalid", () => t("refused.databases.otherSideOfNone"));
  }
  const [other] = otherSidesIn(tx, behind.property.id);
  if (!other) return;
  const { name } = other.property;
  throw new PageError("conflict", () => t("refused.databases.otherSideThere", { property: name }));
}

/** The rows that link to a Page by a Property of theirs, as its other side shows them. */
export const rowsLinking = (
  db: Reader,
  { property, databaseId }: { property: Pick<Property, "id">; databaseId: string },
  { id, template }: Pick<Page, "id" | "template">,
): string[] =>
  db
    .all<{ page: string }>(
      `SELECT pages.id AS page FROM property_values JOIN pages ON pages.id = page_id
       WHERE property_id = ? AND instr(value, ?) > 0 AND parent_id = ? AND ${isRow}
         AND NOT ${pageInTrash} AND (template IS NULL OR template IS ?)
       ORDER BY created_at, pages.rowid`,
      property.id,
      id,
      databaseId,
      template ?? null,
    )
    .map(({ page }) => page);

/**
 * What goes into the Trash or comes out of it along with a Property: the other side of a link
 * goes with it, and comes back with it if it went then. A link comes back with its other side.
 */
export function alongInTrash(
  db: Reader,
  propertyId: string,
  goes: boolean,
): { databaseId: string; id: string }[] {
  const there = everyDatabase(db).filter(({ deleted }) => !deleted);
  if (goes) {
    return otherSidesOf(there, propertyId).map(({ property, database }) => ({
      databaseId: database.id,
      id: property.id,
    }));
  }
  const all = there.flatMap(({ id: databaseId, properties }) =>
    properties.flatMap((property) => (property.deleted ? [{ ...property, databaseId }] : [])),
  );
  const mirrors = propertyOf(db, propertyId)?.property.mirrors;
  // One that went with it was put there right before it.
  const wentBefore = db.get<{ id: string }>(
    `SELECT id FROM trash WHERE rowid = (SELECT rowid - 1 FROM trash WHERE id = ?)`,
    propertyId,
  )?.id;
  return all
    .filter((each) => (each.mirrors === propertyId ? each.id === wentBefore : each.id === mirrors))
    .map(({ id, databaseId }) => ({ databaseId, id }));
}

/** Why a Property can't get another type, whatever else its Database has; undefined when it may. */
export function staysAsItWas(from: PropertyType, to: PropertyType): (() => string) | undefined {
  const stays = [from, to].find(staysAsItIs);
  if (!stays) return undefined;
  if (stays === "pages") return () => t("refused.databases.pagesStay");
  if (stays === "id") return () => t("refused.databases.idStays");
  if (stays === "files") return () => t("refused.databases.filesStay");
  if (stays === "formula") return () => t("refused.databases.formulaStays");
  return isStamp({ type: stays })
    ? () => t("refused.databases.stampStays")
    : () => t("refused.databases.buttonStays");
}

/** Only a number has a look; a Formula keeps its own while it gives something else. */
function refuseLook({ type }: Property): void {
  if (type !== "number" && type !== "formula") {
    throw new PageError("invalid", () => t("refused.databases.lookType"));
  }
}

/** Throws what is wrong with what a Button is to set, but for what it `had` already. */
function refuseSets(
  setup: Pick<DatabaseSetup, "properties">,
  { type, sets = [] }: Pick<Property, "type" | "sets">,
  had: readonly ButtonSet[] = [],
): void {
  if (type !== "button") {
    if (sets.length === 0) return;
    throw new PageError("invalid", () => t("refused.databases.setsType"));
  }
  if (new Set(sets.map(({ property }) => property)).size < sets.length) {
    throw new PageError("invalid", () => t("refused.databases.setsTwice"));
  }
  for (const set of sets) {
    if (had.some((each) => isDeepStrictEqual(each, set))) continue;
    refuseFor(() => setTrouble(setup, set));
  }
}

/** The same for its rules, one of which it may keep as it `had` it. */
function refuseRules(
  setup: Pick<DatabaseSetup, "properties">,
  property: Property,
  rules: readonly Rule[],
  had: readonly Rule[] = [],
): void {
  if (tidyRules(rules).length < rules.length) {
    throw new PageError("invalid", () => t("refused.databases.rulesTwice"));
  }
  for (const rule of rules) {
    if (had.some((each) => isDeepStrictEqual(each, rule))) continue;
    refuseFor(() => ruleTrouble(setup, property, rule));
  }
}

/**
 * A Formula's line as it is kept, which has to work with the Properties there are, whoever
 * gives it. Throws what is wrong with it, or with a line for a Property of another type.
 * One that comes with its whole Database may be a copy of one that stopped working: it stays
 * as broken as it was, which shows in that it names things by their ids.
 */
function lineToKeep(
  tx: Reader,
  databaseId: string,
  setup: Pick<DatabaseSetup, "properties">,
  { id, type, formula }: Pick<Property, "id" | "type" | "formula">,
  { mayBeBroken = false } = {},
): Pick<Property, "formula"> {
  if (type !== "formula") {
    if (formula === undefined) return {};
    throw new PageError("invalid", () => t("refused.databases.lineType"));
  }
  const formulas = formulasAmong(databasesWith(tx, databaseId, setup));
  const place = { database: databaseId, property: id };
  const opened = formulas.open(formula ?? "", place);
  // Read again as it was written, which is where it can be too long.
  const problem = () =>
    (opened.problem ? formulas.open(formula ?? "", place) : formulas.read(opened.line, place))
      .problem;
  if (problem() && mayBeBroken && opened.line !== formula) return { formula };
  refuseFor(() => problem()?.message);
  return { formula: opened.formula!.stored };
}

/** Has a Property hold what another one does, in every Page. */
function copyValues(tx: WriteTransaction, from: string, to: string): void {
  tx.run("DELETE FROM property_values WHERE property_id = ?", to);
  tx.run(
    `INSERT INTO property_values (page_id, property_id, value)
     SELECT page_id, ?, value FROM property_values WHERE property_id = ?`,
    to,
    from,
  );
}

export const oneStatus = () => t("refused.databases.oneStatus");

/** Throws when a link that is there doesn't fit a limit. */
function refuseLimit(
  tx: Reader,
  databaseId: string,
  property: Property,
  limit: Pick<Property, "linksTo" | "single">,
): void {
  const to = limit.linksTo;
  const home =
    to &&
    tx.get<{ title: string }>(
      `SELECT title FROM pages WHERE id = ? AND ${pageIsDatabase} AND NOT ${pageInTrash}`,
      to,
    );
  if (to && !home) throw new PageError("not-found", () => t("refused.databases.noLinkedDatabase"));
  // A link of a Template that doesn't fit is left out where a row starts from it.
  const lists = rowsHolding(tx, databaseId, property.id)
    .filter(({ isTemplate }) => !isTemplate)
    .map(({ value }) => listIn(value));
  const title = home ? pageTitle(home) : "";
  refuseFor(() => limitTrouble(limit, lists, { title, homeOf: homeIn(tx) }));
}

/** The same for one of the Database's Views. */
function changeView(
  tx: WriteTransaction,
  databaseId: string,
  setup: DatabaseSetup,
  change: Extract<SetupChange, { of: "view" }>,
): SetupEdit {
  const row = tx.get<ViewRow>(
    "SELECT * FROM views WHERE id = ? AND database_id = ?",
    change.id,
    databaseId,
  );
  if (change.field === "there") {
    const before = row ? viewFrom(row) : null;
    if (change.to) {
      const to = { ...change.to, name: freeViewName(change.to.name, setup) };
      putView(tx, databaseId, to);
      return { ...change, to, before };
    }
    if (!row) throw noSuchView();
    if (setup.views.length === 1) {
      throw new PageError("conflict", () => t("refused.databases.lastView"));
    }
    tx.run("DELETE FROM views WHERE id = ?", change.id);
    return { ...change, before };
  }
  if (!row) throw noSuchView();
  // As it is kept, with what names a Property that was taken back.
  const view = viewFrom(row);
  refuseFor(() =>
    change.field === "name"
      ? change.to.trim()
        ? viewNameTrouble(change.to, setup, change.id)
        : t("refused.databases.needsName")
      : viewTrouble(givesIn(tx, databaseId, setup), view, { [change.field]: change.to }),
  );
  putView(tx, databaseId, { ...view, [change.field]: change.to });
  return { ...change, before: view[change.field] } as SetupEdit;
}

/** Throws when a value that comes back has a link that its Property is limited against by now. */
export function refuseLinks(db: Reader, propertyId: string, value: StoredValue | null): void {
  const property = propertyOf(db, propertyId)?.property;
  if (property?.type !== "pages") return;
  const trouble = limitTrouble(property, [listIn(value)], { title: "", homeOf: homeIn(db) });
  if (trouble !== null) throw new PageError("conflict", () => t("refused.databases.limited"));
}

/** Those of these links that a Property may hold; one to a Page that is gone may stay in any. */
export const linksWithin = (
  db: Reader,
  { linksTo }: Pick<Property, "linksTo">,
  links: readonly string[],
): string[] =>
  links.filter(
    (id) => limitTrouble({ linksTo }, [[id]], { title: "", homeOf: homeIn(db) }) === null,
  );

/** What a Page is directly in; undefined for one that isn't there. */
export const homeIn = (db: Reader) => (pageId: string) =>
  db.get<{ home: string | null }>(
    `SELECT parent_id AS home FROM pages WHERE id = ? AND NOT ${pageInTrash}`,
    pageId,
  )?.home;

/** The same for one of the values a Choice, Tags or a Status has. */
function changeOption(
  tx: WriteTransaction,
  setup: DatabaseSetup,
  change: Extract<SetupChange, { of: "option" }>,
): SetupEdit {
  const property = setup.properties.find(({ id }) => id === change.in);
  if (!property || property.deleted || !hasOptions(property.type)) throw noSuchProperty();
  const { options = [] } = property;
  const known = options.find(({ id }) => id === change.id);
  const before = known && !known.deleted ? known : null;
  const put = (option: Option) =>
    writeSetup(tx, {
      ...property,
      options: known
        ? options.map((each) => (each.id === option.id ? option : each))
        : [...options, option],
    });
  if (change.field === "there" && change.to) {
    if ((property.type === "status") !== (change.to.part !== undefined)) {
      throw new PageError("invalid", () => t("refused.databases.needsPart"));
    }
    if (!known && options.length >= maxOptions) {
      throw new PageError("conflict", () =>
        t("refused.databases.tooManyValues", { number: maxOptions }),
      );
    }
    const to = { ...change.to, name: freeOptionName(change.to.name, property), deleted: false };
    put(to);
    return { ...change, to, before };
  }
  if (!before) throw noSuchOption();
  const leaves =
    (change.field === "there" && !change.to) ||
    (change.field === "part" && change.to !== before.part);
  if (leaves && isLastOfPart(property, before)) {
    throw new PageError("conflict", () => t("refused.databases.lastInPart"));
  }
  switch (change.field) {
    case "there":
      put({ ...before, deleted: true });
      return { ...change, before };
    case "name": {
      refuseFor(() =>
        change.to.trim()
          ? optionTrouble(change.to, property, before.id)
          : t("refused.databases.needsName"),
      );
      put({ ...before, name: change.to });
      return { ...change, before: before.name };
    }
    case "part":
      if (before.part === undefined)
        throw new PageError("invalid", () => t("refused.databases.partType"));
      put({ ...before, part: change.to });
      return { ...change, before: before.part };
    case "position":
      put({ ...before, position: change.to });
      return { ...change, before: before.position };
    case "colour":
      if (!takesColours(property))
        throw new PageError("invalid", () => t("refused.databases.colorType"));
      put({ ...before, colour: change.to ?? undefined });
      return { ...change, before: before.colour ?? null };
  }
}

/** Makes a Page a Database that is set up like this. */
export function putSetup(tx: WriteTransaction, pageId: string, setup: DatabaseSetup): void {
  const { properties, views, ...own } = setup;
  tx.run("INSERT INTO databases (page_id, setup) VALUES (?, '{}')", pageId);
  writeOwnSetup(tx, pageId, own);
  for (const property of properties) {
    const line = lineToKeep(tx, pageId, setup, property, { mayBeBroken: true });
    putProperty(tx, pageId, { ...property, ...line });
  }
  for (const view of views) putView(tx, pageId, view);
}

const writeOwnSetup = (tx: WriteTransaction, databaseId: string, own: OwnSetup): void =>
  void tx.run("UPDATE databases SET setup = ? WHERE page_id = ?", JSON.stringify(own), databaseId);

/** Keeps a View as it is now, a new one too. */
function putView(tx: WriteTransaction, databaseId: string, view: View): void {
  const { id, position, name, ...rest } = view;
  tx.run(
    `INSERT INTO views (id, database_id, position, name, setup) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE
     SET position = excluded.position, name = excluded.name, setup = excluded.setup`,
    id,
    databaseId,
    position,
    name,
    JSON.stringify(rest satisfies ViewSetup),
  );
}

/** What of a Property is JSON. */
const restOf = ({ id: _id, position: _p, name: _n, type: _t, deleted: _d, ...rest }: Property) =>
  JSON.stringify(rest);

/** Lets go of a Property for good, with its values. Answers as `dropLostOtherSides` does. */
export function forgetProperty(tx: WriteTransaction, propertyId: string): string[] {
  tx.run("DELETE FROM properties WHERE id = ?", propertyId);
  takeFromTrash(tx, propertyId);
  return dropLostOtherSides(tx);
}

/** Lets go of the other sides of links that are gone for good, and says of which Databases they were. */
export function dropLostOtherSides(tx: WriteTransaction): string[] {
  const lost = "setup ->> 'mirrors' NOT IN (SELECT id FROM properties)";
  const databases = tx.all<{ id: string }>(
    `SELECT DISTINCT database_id AS id FROM properties WHERE ${lost}`,
  );
  if (databases.length === 0) return [];
  tx.run(`DELETE FROM properties WHERE ${lost}`);
  dropLostProperties(tx);
  return databases.map(({ id }) => id);
}

const writeSetup = (tx: WriteTransaction, property: Property): void =>
  void tx.run("UPDATE properties SET setup = ? WHERE id = ?", restOf(property), property.id);

function putProperty(tx: WriteTransaction, databaseId: string, property: Property): void {
  const { id, position, name, type } = property;
  tx.run(
    `INSERT INTO properties (id, database_id, position, name, type, setup) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET taken_back = 0, name = excluded.name`,
    id,
    databaseId,
    position,
    name,
    type,
    restOf(property),
  );
}

/** Has a Page hold this for a Property; null for nothing. */
export function putValue(
  tx: WriteTransaction,
  pageId: string,
  propertyId: string,
  value: StoredValue | null,
): void {
  if (value === null) {
    tx.run("DELETE FROM property_values WHERE page_id = ? AND property_id = ?", pageId, propertyId);
    return;
  }
  tx.run(
    `INSERT INTO property_values (page_id, property_id, value) VALUES (?, ?, ?)
     ON CONFLICT (page_id, property_id) DO UPDATE SET value = excluded.value`,
    pageId,
    propertyId,
    JSON.stringify(value),
  );
}

const notADatabase = () => new PageError("not-found", () => t("refused.databases.isNone"));
export const noSuchProperty = () =>
  new PageError("not-found", () => t("refused.databases.noProperty"));
export const noSuchView = () => new PageError("not-found", () => t("refused.databases.noView"));
export const noSuchOption = () => new PageError("not-found", () => t("refused.databases.noValue"));
