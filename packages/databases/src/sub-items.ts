// Rows that stand under another row of their Database, as its sub-items: which one that is,
// says a Pages Property that can link to one row of the same Database. A table and a list
// show them so, each under its row, where a View names that Property.

import type { DatabaseSetup, Property, RowValues, View } from "@loom/contract";
import { isInLines } from "./layout-kinds.ts";
import { propertiesOf } from "./properties.ts";
import { listIn } from "./values.ts";

type Properties = Pick<DatabaseSetup, "properties">;

/** Whether a Property can say under which row another one stands: it links to one Page at most. */
export const makesSubItems = ({ type, single }: Pick<Property, "type" | "single">): boolean =>
  type === "pages" && single === true;

/** Those of a Database whose rows can stand under each other by them, in order. */
export const parentProperties = (setup: Properties, databaseId: string): Property[] =>
  propertiesOf(setup).filter((each) => makesSubItems(each) && each.linksTo === databaseId);

/** The Property that says under which row each one of a View stands; null where they all stand side by side. */
export function underOf(
  { properties }: Properties,
  { layout, under }: Pick<View, "layout" | "under">,
): Property | null {
  if (under === null || !isInLines(layout)) return null;
  const named = properties.find(({ id }) => id === under);
  return named && !named.deleted && makesSubItems(named) ? named : null;
}

/** The Page a row links to there. */
export const parentIn = ({ id }: Property, values: RowValues): string | null =>
  listIn(values[id])[0] ?? null;

/** A row where it stands among the others. */
export interface Nested<Row> {
  row: Row;
  /** How many rows it stands under: none for one that stands by itself. */
  depth: number;
  /** The one it stands under here. */
  parent: string | null;
  /** How many stand right under it. */
  holds: number;
  isFolded: boolean;
}

/**
 * The rows in their order, each followed by those that stand under it. One whose row isn't
 * among them stands by itself, and so does the first of some that stand under each other in
 * a circle, after all others: no row is left out but those under one that is folded.
 */
export function nested<Row extends { id: string }>(
  rows: readonly Row[],
  {
    parentOf,
    isFolded = () => false,
  }: { parentOf: (rowId: string) => string | null; isFolded?: (rowId: string) => boolean },
): Nested<Row>[] {
  const there = new Set(rows.map(({ id }) => id));
  const under = Map.groupBy(rows, ({ id }) => {
    const parent = parentOf(id);
    return parent !== null && parent !== id && there.has(parent) ? parent : null;
  });
  const placed = new Set<string>();
  const all: Nested<Row>[] = [];
  /** Not by itself again and again: rows may stand under each other thousands deep. */
  const place = (first: Row) => {
    const next = [{ row: first, depth: 0, parent: null as string | null, shows: true }];
    for (let now = next.pop(); now; now = next.pop()) {
      const { row, depth, parent, shows } = now;
      if (placed.has(row.id)) continue;
      placed.add(row.id);
      const its = (under.get(row.id) ?? []).filter(({ id }) => !placed.has(id));
      const folds = its.length > 0 && isFolded(row.id);
      if (shows) all.push({ row, depth, parent, holds: its.length, isFolded: folds });
      for (const each of its.toReversed()) {
        next.push({ row: each, depth: depth + 1, parent: row.id, shows: shows && !folds });
      }
    }
  };
  for (const row of under.get(null) ?? []) place(row);
  // What is left stands in circles.
  for (const row of rows) if (!placed.has(row.id)) place(row);
  return all;
}

/** Whether a row stands somewhere under another one, or is that one. */
export function isUnder(
  rowId: string,
  other: string,
  parentOf: (rowId: string) => string | null,
): boolean {
  const met = new Set<string>();
  for (let at: string | null = rowId; at !== null && !met.has(at); at = parentOf(at)) {
    if (at === other) return true;
    met.add(at);
  }
  return false;
}
