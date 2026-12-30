// A Date that Loom fills in: with today as a row is made, or as another Property of the row
// is given a value, such as the day an account's balance was last looked up. What someone
// gives the Date itself always counts before that.

import type {
  DatabaseSetup,
  Day,
  Property,
  RowValues,
  StoredValue,
  TodayWhen,
} from "@loom/contract";
import { t, either, listed } from "@loom/language";
import { isSettable } from "./buttons.ts";
import { propertiesOf } from "./properties.ts";

type Properties = Pick<DatabaseSetup, "properties">;

/** Those a Date follows now: what is in the Trash counts again once it is back. */
export const followedBy = (
  setup: Properties,
  { id, todayWhen }: Pick<Property, "id" | "todayWhen">,
): Property[] => {
  const followed = new Set(todayWhen?.changed);
  return propertiesOf(setup).filter(
    (each) => followed.has(each.id) && each.id !== id && isSettable(each),
  );
};

/** Whether one can be followed: what someone gives a row, by hand or with a Button. */
export const isFollowable = (property: Property, { id }: Pick<Property, "id">): boolean =>
  isSettable(property) && property.id !== id;

/**
 * The Dates that get another value because a row was given some, by Property: today, or
 * null once all that one follows is empty. `held` is what the row holds with what it was
 * given, `given` names all that someone gave it now, and `changed` those of them that are
 * another value than before. A Date can follow a Date.
 */
export function todayIn(
  setup: Properties,
  {
    held,
    given,
    changed,
    today,
    isNew = false,
  }: {
    held: RowValues;
    given: Iterable<string>;
    changed: Iterable<string>;
    today: Day;
    /** Whether the row is only being made. */
    isNew?: boolean;
  },
): Record<string, Day | null> {
  const isGiven = new Set(given);
  const others = new Set(changed);
  const all = propertiesOf(setup).filter(
    ({ id, type, todayWhen }) => type === "date" && todayWhen && !isGiven.has(id),
  );
  const next: Record<string, Day | null> = {};
  const holds = (id: string): StoredValue | null =>
    id in next ? (next[id] ?? null) : (held[id] ?? null);
  // What a Template says of a new row stays.
  const open = all.filter(({ id }) => !isNew || held[id] === undefined);
  for (const { id, todayWhen } of open) {
    if (isNew && todayWhen!.made) {
      next[id] = today;
      others.add(id);
    }
  }
  // Each round has one Date less that could still follow, so it ends.
  let left = open.filter(({ id }) => !(id in next));
  for (;;) {
    const found = left.find((date) => followedBy(setup, date).some(({ id }) => others.has(id)));
    if (!found) break;
    left = left.filter((each) => each !== found);
    const isEmpty = followedBy(setup, found).every(({ id }) => isNothing(holds(id)));
    if (isEmpty && isNew) continue;
    next[found.id] = isEmpty ? null : today;
    others.add(found.id);
  }
  return Object.fromEntries(
    Object.entries(next).filter(([id, value]) => (held[id] ?? null) !== value),
  );
}

const isNothing = (value: StoredValue | null): boolean =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

/** Each once, and nothing where it says nothing. */
export function tidyTodayWhen({ made, changed }: TodayWhen): TodayWhen | null {
  return made || changed.length > 0 ? { made, changed: [...new Set(changed)] } : null;
}

/** "in each new row and when Balance changes"; "" for a Date that Loom never fills in. */
export function todayWhenInWords(
  date: Pick<Property, "id" | "todayWhen">,
  properties: readonly Property[],
): string {
  const names = followedBy({ properties: [...properties] }, date).map(({ name }) => name);
  return listed([
    ...(date.todayWhen?.made ? [t("databases.today.eachRow")] : []),
    ...(names.length > 0 ? [t("databases.today.changes", { names: either(names) })] : []),
  ]);
}

/** Why a Date can't be filled in like this, or null. What it `had` already may stay. */
export function todayWhenTrouble(
  { properties }: Properties,
  date: Property,
  { changed }: TodayWhen,
): string | null {
  if (date.type !== "date") return t("databases.today.onlyDates");
  const had = new Set(date.todayWhen?.changed);
  for (const id of changed) {
    if (had.has(id)) continue;
    const property = properties.find((each) => each.id === id);
    if (!property || property.deleted) return t("databases.trouble.noProperty");
    if (property.id === date.id) return t("databases.today.byItself", { date: date.name });
    if (!isFollowable(property, date)) {
      return t("databases.today.notFilled", { date: date.name, property: property.name });
    }
  }
  return null;
}
