// Rows that wait for others of their Database: which ones, says a Pages Property that links to
// rows of the same Database. A row that waits begins once those it waits for are over, and
// where the person wants that, it moves on as one of them comes to end later
// (docs/adr/0022).

import {
  spanOf,
  type DatabaseSetup,
  type Property,
  type RowValues,
  type Waits,
} from "@loom/contract";
import { t } from "@loom/language";
import { movedTo } from "./dates.ts";
import { addDays } from "./days.ts";
import { isMirror, propertiesOf } from "./properties.ts";
import { daysIn } from "./timelines.ts";
import { listIn } from "./values.ts";
import type { GivenValues } from "./views.ts";

type Setup = Pick<DatabaseSetup, "properties" | "waits">;

/** Whether a Property can say which rows another one waits for. The other side of one can't. */
export const makesWait = (
  property: Pick<Property, "type" | "linksTo" | "mirrors">,
  databaseId: string,
): boolean => property.type === "pages" && property.linksTo === databaseId && !isMirror(property);

/** Those of a Database that can say so, in order. */
export const waitProperties = (
  setup: Pick<DatabaseSetup, "properties">,
  databaseId: string,
): Property[] => propertiesOf(setup).filter((each) => makesWait(each, databaseId));

/** The Dates that say when a row begins and ends; `until` is null where one says both. */
export interface WaitDates {
  from: Property;
  until: Property | null;
}

/**
 * What a Database's rows wait by, as far as it counts now: what is in the Trash, or of another
 * type by now, is passed over. `moves` has the Dates by which rows move on, or null where
 * they stay.
 */
export function waitsOf(
  { properties, waits }: Setup,
  databaseId: string,
): { by: Property; moves: WaitDates | null } | null {
  if (!waits) return null;
  const there = (id: string | null) =>
    properties.find((each) => each.id === id && !each.deleted) ?? null;
  const by = there(waits.by);
  if (!by || !makesWait(by, databaseId)) return null;
  const { moves } = waits;
  const from = moves && there(moves.from);
  if (from?.type !== "date") return { by, moves: null };
  const until = there(moves!.until);
  return { by, moves: { from, until: until?.type === "date" ? until : null } };
}

/** Why rows can't wait by this, or null. */
export function waitsTrouble(
  { properties }: Pick<DatabaseSetup, "properties">,
  databaseId: string,
  { by, moves }: Waits,
): string | null {
  const there = (id: string) => properties.find((each) => each.id === id && !each.deleted);
  const property = there(by);
  if (!property || !makesWait(property, databaseId)) return t("databases.waits.ownRows");
  const dates = moves ? [moves.from, ...(moves.until === null ? [] : [moves.until])] : [];
  return dates.every((id) => there(id)?.type === "date") ? null : t("databases.waits.dates");
}

/** The rows that a row waits for. */
export const waitedFor = ({ id }: Pick<Property, "id">, values: RowValues): readonly string[] =>
  listIn(values[id]);

/** The rows that wait for each one, by its id. */
export function waitingFor<Row extends { id: string }>(
  rows: readonly Row[],
  by: Pick<Property, "id">,
  valuesOf: (rowId: string) => RowValues,
): Map<string, string[]> {
  const waiting = new Map<string, string[]>();
  for (const { id } of rows) {
    for (const other of waitedFor(by, valuesOf(id))) {
      if (other !== id) waiting.set(other, [...(waiting.get(other) ?? []), id]);
    }
  }
  return waiting;
}

/** Whether a row waits for another one, itself or through others in between. */
export function waitsThrough(
  rowId: string,
  other: string,
  itsOf: (rowId: string) => readonly string[],
): boolean {
  const met = new Set([rowId]);
  for (const id of met) {
    if (id === other) return true;
    for (const next of itsOf(id)) met.add(next);
  }
  return false;
}

/** When a row begins and ends: the days, and the times where it has them. */
function reachOf(values: RowValues, { from, until }: WaitDates) {
  const span = spanOf(values[from.id]);
  if (!span) return null;
  const ends = until && spanOf(values[until.id]);
  // One that ends before it begins is on its first day, as on a timeline.
  const { to, until: last, at } = ends && ends.to >= span.from ? ends : span;
  return { begins: { day: span.from, at: span.at }, ends: { day: to, at: last ?? at } };
}

/**
 * How many days a row would have to move on to begin once another one is over: 0 where it
 * does. One is over with its last day, or at its time where both have one.
 */
export function daysTooEarly(waits: RowValues, other: RowValues, dates: WaitDates): number {
  const [its, over] = [reachOf(waits, dates), reachOf(other, dates)];
  if (!its || !over) return 0;
  const between = daysIn({ from: its.begins.day, to: over.ends.day }) - 1;
  const { at: begins } = its.begins;
  const { at: ends } = over.ends;
  const fitsOnTheDay = begins !== undefined && ends !== undefined && begins >= ends;
  return Math.max(0, fitsOnTheDay ? between : between + 1);
}

/** The Dates of a row so many days later, with its times and as long as it is. */
function later(values: RowValues, days: number, { from, until }: WaitDates): GivenValues {
  const moved: GivenValues = {};
  for (const date of [from, ...(until ? [until] : [])]) {
    const held = values[date.id];
    const span = spanOf(held);
    if (span) moved[date.id] = movedTo(String(held), addDays(span.from, days));
  }
  return moved;
}

const isLater = (now: RowValues, before: RowValues, dates: WaitDates): boolean => {
  const [is, was] = [reachOf(now, dates)?.ends, reachOf(before, dates)?.ends];
  if (!is) return false;
  if (!was) return true;
  return is.day > was.day || (is.day === was.day && (is.at ?? "~") > (was.at ?? "~"));
};

/**
 * What the rows that wait hold once others were given another end: `given` has what each of
 * those held before, and `valuesOf` what every row holds now. Only as far as it is needed: a
 * row that begins late enough stays, and so do those that wait for it. None that was given
 * something itself moves, none that is over (`isDone`), and nothing comes any earlier. Each
 * moves once, after all that it waits for, so rows that wait for each other in a circle
 * come to an end as well.
 */
export function movedAlong(
  dates: WaitDates,
  {
    given,
    waiting,
    valuesOf,
    isDone = () => false,
  }: {
    given: ReadonlyMap<string, RowValues>;
    waiting: ReadonlyMap<string, readonly string[]>;
    valuesOf: (rowId: string) => RowValues;
    isDone?: (rowId: string) => boolean;
  },
): Map<string, GivenValues> {
  const isLate = [...given].flatMap(([id, before]) =>
    isLater(valuesOf(id), before, dates) ? [id] : [],
  );
  const goOn = (id: string) =>
    (waiting.get(id) ?? []).filter((each) => !given.has(each) && !isDone(each));
  /** All that may move, those after `isLate`, and how many of these each one waits for. */
  const all = new Set(isLate);
  const open = new Map<string, number>();
  for (const id of all) {
    for (const next of goOn(id)) {
      all.add(next);
      open.set(next, (open.get(next) ?? 0) + 1);
    }
  }
  const moved = new Map<string, GivenValues>();
  const held = (id: string): RowValues => ({ ...valuesOf(id), ...moved.get(id) }) as RowValues;
  /** How far each has to move on, by those before it that did. */
  const needs = new Map<string, number>();
  const left = new Set([...all].filter((id) => !given.has(id)));
  const ready = [...isLate];
  while (ready.length > 0 || left.size > 0) {
    // What is left waits in a circle: the first of those goes first.
    const id = ready.shift() ?? left.values().next().value!;
    left.delete(id);
    const days = needs.get(id) ?? 0;
    if (days > 0) moved.set(id, later(valuesOf(id), days, dates));
    const moves = given.has(id) || days > 0;
    for (const next of goOn(id)) {
      if (!left.has(next)) continue;
      if (moves) {
        const early = daysTooEarly(valuesOf(next), held(id), dates);
        needs.set(next, Math.max(needs.get(next) ?? 0, early));
      }
      open.set(next, open.get(next)! - 1);
      if (open.get(next) === 0) ready.push(next);
    }
  }
  return moved;
}
