// Sprints: the rows of a Database, each with a Date from its first day to its last. A Task
// is in one by a Pages Property, which says by which Date there (docs/adr/0025). Which one is
// the current one follows from the day it is, and is worked out, never kept.

import {
  spanOf,
  type ConditionTest,
  type Day,
  type DatabaseSetup,
  type Property,
  type Repeat,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { addDays } from "./days.ts";
import { isDone } from "./reminders.ts";
import { isMirror, propertiesOf } from "./properties.ts";
import { listIn } from "./values.ts";

/** The sprint that is over, the one that today is in, and the one after it, by their Pages. */
export interface SprintsNow {
  last?: string | undefined;
  current?: string | undefined;
  next?: string | undefined;
}
/** What a Pages Property to sprints knows of them once it is worked out (`workedOut`). */
export interface KnowsSprints {
  sprintsNow?: SprintsNow | undefined;
}

export const sprintTests = ["current-sprint", "next-sprint", "last-sprint"] as const;
const asked: Partial<Record<ConditionTest, keyof SprintsNow>> = {
  "current-sprint": "current",
  "next-sprint": "next",
  "last-sprint": "last",
};
export const asksForSprint = (test: ConditionTest): boolean => test in asked;

/** The sprint that a condition asks for, by its Page; undefined where there is none now. */
export const sprintAsked = (
  property: Property & KnowsSprints,
  test: ConditionTest,
): string | undefined => property.sprintsNow?.[asked[test]!];

/** Whether the rows a Property links to are sprints. */
export const linksToSprints = (
  property: Pick<Property, "type" | "linksTo" | "mirrors" | "sprints">,
): boolean =>
  property.type === "pages" &&
  property.linksTo !== undefined &&
  property.sprints !== undefined &&
  !isMirror(property);

/** The Property that says in which sprint a Task is, the first one. */
export const sprintProperty = (
  setup: Pick<DatabaseSetup, "properties">,
): (Property & KnowsSprints) | undefined => propertiesOf(setup).find(linksToSprints);

/**
 * Which rows are the last, the current and the next sprint. Where two overlap, the one that
 * began later is the current one.
 */
export function sprintsNow(
  rows: Iterable<{ id: string; days: StoredValue | null | undefined }>,
  today: Day,
): SprintsNow {
  const all = [...rows]
    .flatMap(({ id, days }) => {
      const span = spanOf(days);
      return span ? [{ id, ...span }] : [];
    })
    .toSorted((a, b) => (a.from === b.from ? (a.id < b.id ? -1 : 1) : a.from < b.from ? -1 : 1));
  return {
    last: all
      .filter(({ to }) => to < today)
      .reduce<(typeof all)[number] | undefined>(
        (last, each) => (last && last.to > each.to ? last : each),
        undefined,
      )?.id,
    current: all.findLast(({ from, to }) => from <= today && to >= today)?.id,
    next: all.find(({ from }) => from > today)?.id,
  };
}

/**
 * The open Tasks that are to go on in a later sprint, and in which: those the last one left
 * behind go to the current one, and once there are none, those of the current one to the
 * next. Null where nothing is left, or there is no sprint to go to.
 */
export function leftOver<Row extends { id: string }>(
  setup: Pick<DatabaseSetup, "properties">,
  rows: readonly Row[],
  valuesOf: (rowId: string) => RowValues,
): { rows: Row[]; by: Property & KnowsSprints; from: string; to: string } | null {
  const by = sprintProperty(setup);
  if (!by) return null;
  const { last, current, next } = by.sprintsNow ?? {};
  for (const [from, to] of [
    [last, current],
    [current, next],
  ]) {
    if (from === undefined || to === undefined) continue;
    const left = rows.filter(({ id }) => {
      const values = valuesOf(id);
      return listIn(values[by.id]).includes(from) && !isDone(setup, values);
    });
    if (left.length > 0) return { rows: left, by, from, to };
  }
  return null;
}

/** What a Task's Property holds once it goes from one sprint to another. */
export const inSprint = (held: StoredValue | undefined, from: string, to: string): string[] => [
  ...new Set(listIn(held).map((each) => (each === from ? to : each))),
];

/** The longest a sprint can be, in weeks. */
export const longestSprint = 8;

/** The days of a sprint that begins on this one. */
export const sprintDays = (from: Day, weeks: number): { from: Day; to: Day } => ({
  from,
  to: addDays(from, weeks * 7 - 1),
});

/**
 * When the Template of sprints makes another one: as the one before it begins, so that
 * there always is a next one to put Tasks in. `from` is the first day of the first one, which
 * is there, as is the one after it.
 */
export const sprintRepeat = (from: Day, weeks: number, date: string): Repeat => ({
  every: weeks,
  unit: "week",
  from: addDays(from, 2 * weeks * 7),
  date,
  ahead: weeks * 7,
});
