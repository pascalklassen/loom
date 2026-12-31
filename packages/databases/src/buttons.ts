// What a Button does to its row: which of the Properties it names it can still set, what
// the row would hold then, and whether it holds all of that already. The server presses it
// and a window shows it by the same rules.

import {
  firstDay,
  type ButtonSet,
  type DatabaseSetup,
  type Day,
  type Property,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { t, listed } from "@loom/language";
import { sameValue } from "./conditions.ts";
import { movedTo } from "./dates.ts";
import { addDays } from "./days.ts";
import { heldValue, hasOptions, optionOf, optionsOf } from "./options.ts";
import { isReckoned } from "./properties.ts";
import { followingFrom } from "./rules.ts";
import { fittingValue, isStamp, valueInWords, type Around } from "./values.ts";
import type { GivenValues } from "./views.ts";

type Properties = Pick<DatabaseSetup, "properties">;
type Button = Pick<Property, "sets">;

/** What a Page is directly in; undefined for one that isn't there. */
export type HomeOf = (pageId: string) => string | null | undefined;

/**
 * Whether a row can be given values for it: not what Loom works out, notes or counts, nor a Button,
 * nor the other side of a link, which is kept in other rows.
 */
export const isSettable = (property: Pick<Property, "type" | "mirrors">): boolean =>
  !isReckoned(property) &&
  property.type !== "button" &&
  property.type !== "id" &&
  !isStamp(property);

/** Whether a row has something to say for it: a Button only does something. */
export const holdsValues = ({ type }: Pick<Property, "type">): boolean => type !== "button";

type WorkedOut = Extract<NonNullable<ButtonSet["to"]>, { today: true } | { add: number }>;

/** Whether what a row then holds depends on the day or on what it held, and is no value itself. */
export const isWorkedOut = (to: ButtonSet["to"]): to is WorkedOut =>
  typeof to === "object" && to !== null && !Array.isArray(to);

/** Whether it is the day of the press, or one so many days from it. */
export const setsToday = (to: ButtonSet["to"]): to is Extract<WorkedOut, { today: true }> =>
  isWorkedOut(to) && "today" in to;

/** Whether it adds to a number. */
export const addsTo = (to: ButtonSet["to"]): to is Extract<WorkedOut, { add: number }> =>
  isWorkedOut(to) && "add" in to;

/**
 * What a row holds for a Property once this is set on a day, given what it `held`. Another
 * day than that of the press leaves a Date its time and its length, as any move of it does.
 */
export function givenBy(
  to: ButtonSet["to"],
  held: StoredValue | null,
  today: Day,
): StoredValue | null {
  if (addsTo(to)) return exactly((typeof held === "number" ? held : 0) + to.add);
  if (!setsToday(to)) return to === false ? null : to;
  return to.plus ? movedTo(String(held), addDays(today, to.plus)) : today;
}
/** Without what adding up in binary leaves behind: 0.1 and 0.2 are 0.3. */
const exactly = (sum: number) => Number(sum.toPrecision(15));

/** One line of a Button as it stands now. */
export interface SetNow {
  set: ButtonSet;
  /** Also one in the Trash; undefined for one that is gone for good. */
  property: Property | undefined;
  /** What it puts there: undefined where the line counts for nothing now. */
  to: ButtonSet["to"] | undefined;
  /** Why the line, or a part of it, is skipped, as it stands after the name. */
  skipped: string | null;
}

/** What each line of a Button does now. What names something deleted is skipped, and says so. */
export function setsOf(
  { properties }: Properties,
  { sets = [] }: Button,
  /** Without it every Page counts as there. */
  homeOf?: HomeOf,
): SetNow[] {
  return sets.map((set) => {
    const property = properties.find(({ id }) => id === set.property);
    const skip = (skipped: string) => ({ set, property, to: undefined, skipped });
    if (!property || property.deleted) return skip(t("databases.skipped.deleted"));
    const counts = { set, property, to: set.to, skipped: null };
    if (isWorkedOut(set.to)) {
      return fitsType(property, set.to) ? counts : skip(t("databases.skipped.anotherType"));
    }
    if (set.to === null) {
      return property.type === "status" ? skip(t("databases.skipped.alwaysHasValue")) : counts;
    }
    const { left, gone } = partsLeft(property, set.to, homeOf);
    if (left === undefined) return skip(t("databases.skipped.anotherType"));
    if (!gone) return { ...counts, to: left };
    return {
      ...counts,
      to: left ?? undefined,
      skipped: t(left === null ? "databases.skipped.allGone" : "databases.skipped.partGone", {
        gone: gone.words,
        count: gone.count,
      }),
    };
  });
}

const fitsType = ({ type }: Property, to: WorkedOut) =>
  type === (setsToday(to) ? "date" : "number");

/** What of a value its Property can still hold, undefined when it is of another type; and the rest. */
function partsLeft(
  property: Property,
  to: StoredValue,
  homeOf: HomeOf | undefined,
): { left: StoredValue | null | undefined; gone?: { words: string; count: number } | undefined } {
  if (hasOptions(property.type)) {
    const asked = [to].flat().map(String);
    const known = asked.flatMap((id) => property.options?.find((each) => each.id === id) ?? []);
    if (known.length < asked.length || Array.isArray(to) !== (property.type === "tags")) {
      return { left: undefined };
    }
    const gone = known
      .filter(({ id }) => !optionOf(property, id))
      .map(({ name: title }) => t("common.quoted", { title }));
    return { left: heldValue(property, to), gone: counting(gone.length, listed(gone)) };
  }
  if (property.type === "pages") {
    if (!Array.isArray(to)) return { left: undefined };
    const { linksTo, single } = property;
    const there = to.filter((id) => {
      if (!homeOf) return true;
      const home = homeOf(id);
      return home !== undefined && (linksTo === undefined || home === linksTo);
    });
    const left = single ? there.slice(0, 1) : there;
    const gone = to.length - there.length;
    return {
      left: left.length > 0 ? left : null,
      gone: counting(gone, t("databases.skipped.pagesGone", { count: gone })),
    };
  }
  return { left: fittingValue(property, to) };
}
const counting = (count: number, words: string) => (count === 0 ? undefined : { words, count });

/** What a press would do to a row. */
export type Press =
  /** Nothing is set up that it could set. */
  | { is: "empty" }
  /** The row holds all of it. */
  | { is: "done" }
  /** The row holds these then, by Property: those that are another now, and what follows from them. */
  | { is: "ready"; values: GivenValues };

export function pressOf(
  setup: Properties,
  button: Button,
  { values, today, homeOf }: { values: RowValues; today: Day; homeOf: HomeOf },
): Press {
  const all = setsOf(setup, button, homeOf).flatMap(({ property, to }) =>
    property && to !== undefined ? [{ property, to }] : [],
  );
  if (all.length === 0) return { is: "empty" };
  const held = ({ id }: Property) => values[id] ?? null;
  const isDone = all.every(({ property, to }) => {
    if (addsTo(to)) return to.add === 0;
    if (!setsToday(to)) return sameSet(held(property), to);
    // The day it was pressed was another one; one that is counted from it goes on.
    return to.plus ? firstDay(held(property)) === addDays(today, to.plus) : held(property) !== null;
  });
  if (isDone) return { is: "done" };
  const next = all.map(({ property, to }) => ({
    property,
    to: givenBy(to, held(property), today),
  }));
  const set: GivenValues = Object.fromEntries(
    next.flatMap(({ property, to }) => (sameSet(held(property), to) ? [] : [[property.id, to]])),
  );
  const follows = followingFrom(setup, {
    held: { ...values, ...set } as RowValues,
    given: all.map(({ property }) => property.id),
    changed: Object.keys(set),
    today,
    homeOf,
  });
  return { is: "ready", values: { ...set, ...follows } };
}

/** The order that Tags or links were given in is no difference. */
const sameSet = (a: StoredValue | null, b: StoredValue | null): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((each) => b.includes(each))
    : sameValue(a === false ? null : a, b === false ? null : b);

/** Why a press does nothing yet, for a Button without anything that it could set. */
export const emptyButton = ({ sets = [] }: Button): string =>
  t(sets.length === 0 ? "databases.buttons.empty" : "databases.buttons.allGone");

/** What a Button starts with for a Property, until the person says otherwise. */
export function newSet(property: Property): ButtonSet {
  const of = (to: ButtonSet["to"]) => ({ property: property.id, to });
  if (property.type === "date") return of({ today: true });
  if (property.type === "checkbox") return of(true);
  const options = optionsOf(property);
  if (property.type === "status") {
    return of((options.find(({ part }) => part === "done") ?? options[0])?.id ?? null);
  }
  return of(null);
}

/**
 * Why a Button can't set this at all, or null. What was deleted is no reason: it is skipped
 * for as long as it is, and counts again once it is restored.
 */
export function setTrouble({ properties }: Properties, { property: id, to }: ButtonSet) {
  const property = properties.find((each) => each.id === id);
  if (!property) return t("databases.trouble.noProperty");
  const named = { property: property.name };
  if (!isSettable(property)) return t("databases.buttons.cantSet", named);
  if (to === null)
    return property.type === "status" ? t("databases.buttons.alwaysHasValue", named) : null;
  const known = { ...property, options: property.options?.map(undeleted) };
  const isFit = isWorkedOut(to)
    ? fitsType(property, to)
    : (fittingValue(known, to) ?? undefined) !== undefined || to === false;
  return isFit ? null : t("databases.buttons.cantHold", named);
}
const undeleted = <Each>(each: Each) => ({ ...each, deleted: false });

/** "Status to Done", "Watered to the day it is pressed", "Times plus 1", "Size to nothing" */
export function setInWords(
  property: Property,
  to: ButtonSet["to"],
  { titleOf, today }: Pick<Around, "titleOf" | "today"> = {},
): string {
  const named = { property: property.name };
  if (addsTo(to)) {
    const value = valueInWords(property, Math.abs(to.add), { whole: true });
    return t(to.add < 0 ? "databases.buttons.less" : "databases.buttons.more", { ...named, value });
  }
  if (setsToday(to)) {
    const { plus = 0 } = to;
    if (plus === 0) return t("databases.buttons.toPressDay", named);
    return t(plus < 0 ? "databases.buttons.toDaysBefore" : "databases.buttons.toDaysAfter", {
      ...named,
      count: Math.abs(plus),
    });
  }
  if (to !== null && to === today && property.type === "date") {
    return t("databases.buttons.toToday", named);
  }
  const words = valueInWords(property, to, { titleOf, whole: true });
  const value = words || (property.type === "checkbox" ? t("databases.no") : "");
  return value
    ? t("databases.buttons.to", { ...named, value })
    : t("databases.buttons.toNothing", named);
}

/** "Status to Done and Watered to today"; "" for nothing. */
export const setsInWords = (all: readonly string[]): string => listed(all);
