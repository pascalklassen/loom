// A View as a calendar: which Property gives the days, and which rows stand on each.
// Which days a month shows are the date picker's rules (`@loom/ui/lib/month`).

import {
  firstDay,
  spanOf,
  type DatabaseSetup,
  type Day,
  type Property,
  type RowValues,
  type View,
} from "@loom/contract";
import { propertiesOf } from "./properties.ts";
import { dueDateOf } from "./tasks.ts";
import { givesDays } from "./values.ts";

type Properties = Pick<DatabaseSetup, "properties">;

/** Whether a row can be put on another day: what a Formula gives can't be changed. */
export const isDaySettable = ({ type }: Pick<Property, "type">): boolean => type === "date";

/** Those a calendar could take its days from: the due date first, then each Date, then Formulas. */
export function dayProperties(setup: Pick<DatabaseSetup, "properties" | "dueDate">): Property[] {
  const due = dueDateOf(setup);
  const others = propertiesOf(setup).filter((each) => givesDays(each) && each !== due);
  return [
    ...(due ? [due] : []),
    ...others.filter(isDaySettable),
    ...others.filter((each) => !isDaySettable(each)),
  ];
}

/**
 * The Property a calendar's days come from. Without one, `lost` is what the View names all
 * the same: it was deleted, or gives no day by now.
 */
export function daysFrom(
  { properties }: Properties,
  { on }: Pick<View, "on">,
): { on: Property } | { on: null; lost: Property | null } {
  const named = properties.find(({ id }) => id === on) ?? null;
  return named && !named.deleted && givesDays(named) ? { on: named } : { on: null, lost: named };
}

export interface RowsByDay<Row> {
  /** Only days that have any, each with its rows in the order they came in. A row stands on its first day. */
  days: ReadonlyMap<Day, Row[]>;
  /** Those without a day. */
  none: Row[];
}

/** Those of a day from morning to evening, under the ones that are for all of it. */
export const throughTheDay = <Row extends { id: string }>(
  rows: readonly Row[],
  { on, valuesOf }: { on: Property; valuesOf: (rowId: string) => RowValues },
): Row[] => rows.toSorted((a, b) => timeOf(valuesOf(a.id)[on.id]) - timeOf(valuesOf(b.id)[on.id]));
const timeOf = (value: unknown) => Number(spanOf(value)?.at?.replace(":", "") ?? -1);

export function rowsByDay<Row extends { id: string }>(
  rows: readonly Row[],
  { on, valuesOf }: { on: Pick<Property, "id">; valuesOf: (rowId: string) => RowValues },
): RowsByDay<Row> {
  const days = new Map<Day, Row[]>();
  const none: Row[] = [];
  for (const row of rows) {
    const day = firstDay(valuesOf(row.id)[on.id]);
    if (day === null) {
      none.push(row);
      continue;
    }
    const there = days.get(day);
    if (there) there.push(row);
    else days.set(day, [row]);
  }
  return { days, none };
}
