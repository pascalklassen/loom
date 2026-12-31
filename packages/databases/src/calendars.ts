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
import { addDays } from "./days.ts";
import { propertiesOf } from "./properties.ts";
import { dueDateOf } from "./tasks.ts";
import type { Span } from "./timelines.ts";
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
  /** Only days that have any, each with its rows in the order they came in. A row stands by its first day. */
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

/** Whether a row goes on over midnight: it is on more than one day. */
export const isOverDays = (value: unknown): boolean => {
  const span = spanOf(value);
  return span !== null && span.to > span.from;
};

/** A row over several days, as far as it is in a stretch of them. */
export interface CalendarBar<Row> extends Span {
  row: Row;
  isFromBefore: boolean;
  goesOn: boolean;
  /** Bars that share a day have lanes of their own, the first one 0. */
  lane: number;
}

/**
 * The rows that go over several days with one in the stretch, such as a week. The one that
 * begins first is on top, and of those that begin together the longest.
 */
export function barsIn<Row extends { id: string }>(
  rows: readonly Row[],
  {
    on,
    valuesOf,
    stretch,
  }: { on: Pick<Property, "id">; valuesOf: (rowId: string) => RowValues; stretch: Span },
): CalendarBar<Row>[] {
  const all = rows
    .flatMap((row) => {
      const span = spanOf(valuesOf(row.id)[on.id]);
      const isIn =
        span && span.to > span.from && span.to >= stretch.from && span.from <= stretch.to;
      return isIn ? { row, from: span.from, to: span.to } : [];
    })
    .toSorted((a, b) => compared(a.from, b.from) || compared(b.to, a.to));
  /** The last day that each lane is taken. */
  const taken: Day[] = [];
  return all.map(({ row, from, to }) => {
    const isFromBefore = from < stretch.from;
    const goesOn = to > stretch.to;
    const seen = { from: isFromBefore ? stretch.from : from, to: goesOn ? stretch.to : to };
    const free = taken.findIndex((last) => last < seen.from);
    const lane = free === -1 ? taken.length : free;
    taken[lane] = seen.to;
    return { row, ...seen, isFromBefore, goesOn, lane };
  });
}
const compared = (a: Day, b: Day) => (a < b ? -1 : a > b ? 1 : 0);

/** The rows of each day in a stretch, also of those that a row goes on over: that one is first there. */
export function rowsOnDays<Row extends { id: string }>(
  { days }: Pick<RowsByDay<Row>, "days">,
  given: { on: Pick<Property, "id">; valuesOf: (rowId: string) => RowValues; stretch: Span },
): ReadonlyMap<Day, Row[]> {
  const bars = barsIn([...days.values()].flat(), given);
  const all = new Map<Day, Row[]>();
  for (let day = given.stretch.from; day <= given.stretch.to; day = addDays(day, 1)) {
    const over = bars.filter(({ from, to }) => from <= day && to >= day).map(({ row }) => row);
    const own = (days.get(day) ?? []).filter((row) => !over.includes(row));
    if (over.length + own.length > 0) all.set(day, [...over, ...own]);
  }
  return all;
}
