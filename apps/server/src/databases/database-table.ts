// Databases as loom.db keeps them: their Properties, their Views and what their
// rows hold. Only `Pages` writes here, in the transaction that keeps the change
// itself, its history and Search's index (src/pages/pages.ts).

import type {
  DatabaseSetup,
  Property,
  RowValues,
  SetupEdit,
  StoredValue,
  ValuesOfRow,
  View,
} from "@loom/contract";
import { freeName, nameTrouble, propertiesOf, valueInWords, valueToEdit } from "@loom/databases";
import type { WriteTransaction } from "../db/database.ts";
import { PageError } from "../pages/page-error.ts";

type Reader = Pick<WriteTransaction, "all" | "get">;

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
}

const propertyFrom = ({ id, position, name, type, setup }: PropertyRow): Property => ({
  ...(JSON.parse(setup) as object),
  id,
  position,
  name,
  type,
  deleted: false,
});

interface ViewRow {
  id: string;
  position: number;
  name: string;
  setup: string;
}

const viewFrom = ({ id, position, name, setup }: ViewRow): View => ({
  ...(JSON.parse(setup) as Pick<View, "layout" | "shown">),
  id,
  position,
  name,
});

// -- reading

/** How a Database is set up; null for any other Page. */
export function setupOf(db: Reader, databaseId: string): DatabaseSetup | null {
  if (!db.get("SELECT 1 FROM databases WHERE page_id = ?", databaseId)) return null;
  const properties = db
    .all<PropertyRow>(
      "SELECT * FROM properties WHERE database_id = ? AND taken_back = 0 ORDER BY position, id",
      databaseId,
    )
    .map(propertyFrom);
  const there = new Set(properties.map(({ id }) => id));
  const views = db
    .all<ViewRow>("SELECT * FROM views WHERE database_id = ? ORDER BY position, id", databaseId)
    .map(viewFrom)
    // One that was taken back keeps its place for the Redo.
    .map((view) => ({ ...view, shown: view.shown.filter((id) => there.has(id)) }));
  return { properties, views };
}

/** A Property, and the Database it is one of; also one that was taken back. */
export function propertyOf(
  db: Reader,
  propertyId: string,
): { property: Property; databaseId: string; takenBack: boolean } | undefined {
  const row = db.get<PropertyRow>("SELECT * FROM properties WHERE id = ?", propertyId);
  return (
    row && {
      property: propertyFrom(row),
      databaseId: row.database_id,
      takenBack: row.taken_back === 1,
    }
  );
}

/** What Pages hold for the Properties of the Database they are in now. */
const held = `property_values
  JOIN pages ON pages.id = property_values.page_id
  JOIN properties ON properties.id = property_values.property_id
    AND properties.database_id = pages.parent_id AND properties.taken_back = 0`;

/** What a row holds; nothing for a Page that is none. */
export function valuesOf(db: Reader, pageId: string): RowValues {
  const rows = db.all<{ id: string; value: string }>(
    `SELECT properties.id, value FROM ${held} WHERE property_values.page_id = ?`,
    pageId,
  );
  return Object.fromEntries(rows.map(({ id, value }) => [id, JSON.parse(value) as StoredValue]));
}

/** What all rows of a Database hold, but for those that hold nothing; those in the Trash too. */
export function valuesOfRows(db: Reader, databaseId: string): ValuesOfRow[] {
  return db
    .all<{ page: string; held: string }>(
      `SELECT pages.id AS page, json_group_object(properties.id, json(value)) AS held
       FROM ${held} WHERE pages.parent_id = ? GROUP BY pages.id`,
      databaseId,
    )
    .map((row) => ({ page: row.page, values: JSON.parse(row.held) as RowValues }));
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

/** The Pages that hold something for a Property. */
export function pagesWithValue(db: Reader, propertyId: string): string[] {
  return db
    .all<{ page_id: string }>(
      "SELECT page_id FROM property_values WHERE property_id = ?",
      propertyId,
    )
    .map(({ page_id }) => page_id);
}

/**
 * What a row holds as Search finds it, a line for each value: as it is shown,
 * days whole. A tick isn't found. `typed` adds what the person may type for it
 * instead: "1200" for "1,200".
 */
export function valuesToFind(db: Reader, pageId: string, { typed }: { typed: boolean }): string[] {
  return db
    .all<{ value: string; type: Property["type"] }>(
      `SELECT value, type FROM ${held} WHERE property_values.page_id = ?
       ORDER BY properties.position, properties.id`,
      pageId,
    )
    .flatMap(({ value: json, type }) => {
      const value = JSON.parse(json) as StoredValue;
      if (type === "checkbox") return [];
      const shown = valueInWords({ type }, value);
      const plain = valueToEdit({ type }, value);
      return typed && plain !== shown ? [shown, plain] : [shown];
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
 * whoever gives it.
 */
export function changeSetup(tx: WriteTransaction, pageId: string, change: SetupChange): SetupEdit {
  const setup = setupOf(tx, pageId);
  if (change.of === "database") {
    if (change.to === null) {
      if (!setup) throw notADatabase();
      if (propertiesOf(setup).length > 0) {
        throw new PageError("conflict", "This Database has Properties by now, so it stays one.");
      }
      tx.run("DELETE FROM databases WHERE page_id = ?", pageId);
    } else {
      if (setup) throw new PageError("conflict", "This Page is a Database already.");
      putSetup(tx, pageId, change.to);
    }
    return { ...change, before: setup };
  }
  if (!setup) throw notADatabase();
  if (change.of === "view") {
    const row = tx.get<ViewRow>(
      "SELECT * FROM views WHERE id = ? AND database_id = ?",
      change.id,
      pageId,
    );
    if (!row) throw new PageError("not-found", "There's no such View in this Database.");
    const { layout, shown } = viewFrom(row);
    const kept = { layout, shown: change.to } satisfies Pick<View, "layout" | "shown">;
    tx.run("UPDATE views SET setup = ? WHERE id = ?", JSON.stringify(kept), change.id);
    return { ...change, before: shown };
  }
  const before = setup.properties.find(({ id }) => id === change.id) ?? null;
  if (change.field === "there") {
    const to = change.to && { ...change.to, name: freeName(change.to.name, setup.properties) };
    if (to) putProperty(tx, pageId, to);
    else tx.run("UPDATE properties SET taken_back = 1 WHERE id = ?", change.id);
    return { ...change, to, before };
  }
  if (!before) throw noSuchProperty();
  const trouble = nameTrouble(change.to, setup.properties, change.id);
  if (trouble !== null) throw new PageError("conflict", trouble);
  tx.run("UPDATE properties SET name = ? WHERE id = ?", change.to, change.id);
  return { ...change, before: before.name };
}

/** Makes a Page a Database that is set up like this. */
export function putSetup(tx: WriteTransaction, pageId: string, setup: DatabaseSetup): void {
  tx.run("INSERT INTO databases (page_id, setup) VALUES (?, '{}')", pageId);
  for (const property of setup.properties) putProperty(tx, pageId, property);
  for (const { id, position, name, ...rest } of setup.views) {
    tx.run(
      "INSERT INTO views (id, database_id, position, name, setup) VALUES (?, ?, ?, ?, ?)",
      id,
      pageId,
      position,
      name,
      JSON.stringify(rest),
    );
  }
}

function putProperty(tx: WriteTransaction, databaseId: string, property: Property): void {
  const { id, position, name, type, deleted: _, ...rest } = property;
  tx.run(
    `INSERT INTO properties (id, database_id, position, name, type, setup) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET taken_back = 0, name = excluded.name`,
    id,
    databaseId,
    position,
    name,
    type,
    JSON.stringify(rest),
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

const notADatabase = () => new PageError("not-found", "This Page is no Database.");
export const noSuchProperty = () =>
  new PageError("not-found", "There's no such Property in this Database any more.");
