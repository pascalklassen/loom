// A View as a board: which Property its columns come from, which rows stand in each as
// cards, and what a card holds that is made in one.

import {
  noValueColumn,
  type DatabaseSetup,
  type Option,
  type Property,
  type PropertyType,
  type RowValues,
  type StoredValue,
  type View,
} from "@loom/contract";
import { optionOf, optionsOf, settled } from "./options.ts";
import { propertiesOf, shownIn } from "./properties.ts";

type Properties = Pick<DatabaseSetup, "properties">;

/** Whether its values can be a board's columns: a row has one of them at most. */
export const makesColumns = ({ type }: { type: PropertyType }): boolean =>
  type === "status" || type === "choice";

/** Those a board could take its columns from: the Status first, then each Choice in order. */
export function columnProperties(setup: Properties): Property[] {
  const all = propertiesOf(setup).filter(makesColumns);
  return [
    ...all.filter(({ type }) => type === "status"),
    ...all.filter(({ type }) => type !== "status"),
  ];
}

/**
 * The Property a board's columns come from. Without one, `lost` is what the View
 * names all the same: it was deleted, or is of another type by now.
 */
export function columnsFrom(
  { properties }: Properties,
  { by }: Pick<View, "by">,
): { by: Property } | { by: null; lost: Property | null } {
  const named = properties.find(({ id }) => id === by) ?? null;
  return named && !named.deleted && makesColumns(named) ? { by: named } : { by: null, lost: named };
}

/**
 * Those a View says something of, where its rows stand in a table: what it shows, and
 * of a board also what its columns come from, as a card stands in the column of its value.
 */
export function toldIn(setup: Properties, view: Pick<View, "layout" | "by" | "shown">): Property[] {
  const { by } = view.layout === "board" ? columnsFrom(setup, view) : { by: null };
  const shown = shownIn(setup, view);
  return by && !shown.includes(by) ? [by, ...shown] : shown;
}

export interface BoardColumn<Row> {
  /** The option's id, or `noValueColumn`. */
  id: string;
  /** Null for the rows without a value. */
  option: Option | null;
  rows: Row[];
}

/**
 * A column for each value, in the person's order, after one for the rows without any where
 * there are some. A Task without a status is one whose values aren't known yet, as it was
 * just made elsewhere: it stands where it starts.
 */
export function columnsOf<Row extends { id: string }>(
  rows: readonly Row[],
  {
    by,
    valuesOf,
    withNone = false,
  }: {
    by: Property;
    valuesOf: (rowId: string) => RowValues;
    /** Has the column for those without a value also while there are none. */
    withNone?: boolean;
  },
): BoardColumn<Row>[] {
  const none: BoardColumn<Row> = { id: noValueColumn, option: null, rows: [] };
  const columns = optionsOf(by).map((option): BoardColumn<Row> => ({
    id: option.id,
    option,
    rows: [],
  }));
  const byId = new Map(columns.map((column) => [column.id, column]));
  for (const row of rows) {
    const value = settled(by, valuesOf(row.id)[by.id] ?? null);
    (byId.get(String(value)) ?? none).rows.push(row);
  }
  return none.rows.length > 0 || withNone ? [none, ...columns] : columns;
}

/** A board's folded columns as they stand, also those that no row is in. */
export const foldedOf = (
  by: Property,
  { folded }: Pick<View, "folded">,
): Pick<BoardColumn<never>, "id" | "option">[] =>
  columnsOf([], { by, valuesOf: () => ({}), withNone: true }).filter(({ id }) =>
    folded.includes(id),
  );

/** What a column is called: "Doing", "No Size". */
export const columnName = (
  by: Pick<Property, "name">,
  { option }: Pick<BoardColumn<unknown>, "option">,
): string => option?.name ?? `No ${by.name}`;

/** The value a row has in a column; null where it has none. */
export const valueInColumn = (column: string): StoredValue | null =>
  column === noValueColumn ? null : column;

/** The column a new row that holds these values stands in. */
export function columnOfNew(by: Property, values: RowValues): string {
  const value = settled(by, values[by.id] ?? null);
  return optionOf(by, value)?.id ?? noValueColumn;
}

/** The same values for a row that is made in a column: the column's own counts. */
export function valuesOfNewIn(
  values: RowValues,
  by: Pick<Property, "id">,
  column: string,
): RowValues {
  const { [by.id]: _, ...others } = values;
  const value = valueInColumn(column);
  return value === null ? others : { ...others, [by.id]: value };
}
