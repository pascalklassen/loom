// What a Database does by itself: once a row's Status, Choice or Checkbox becomes a certain
// value, its rule sets others of the row, as one press of a Button would. The Dates that Loom
// puts today in go by what a rule set too (`todayIn`).

import type {
  ButtonSet,
  DatabaseSetup,
  Property,
  PropertyType,
  RowValues,
  Rule,
  StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import {
  givenBy,
  setInWords,
  setsInWords,
  setsOf,
  setsToday,
  setTrouble,
  type HomeOf,
} from "./buttons.ts";
import { sameValue } from "./conditions.ts";
import { hasOptions, optionOf } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { todayIn } from "./today-when.ts";
import type { Around } from "./values.ts";
import type { GivenValues } from "./views.ts";

type Properties = Pick<DatabaseSetup, "properties">;

/** Whether one has rules: what holds one of a few values, so that each can have its own. */
export const takesRules = ({ type }: { type: PropertyType }): boolean =>
  type === "status" || type === "choice" || type === "checkbox";

/** What a rule waits for, in words: "Done", "checked"; null for a value that was deleted. */
export function becomesInWords(property: Property, { becomes }: Pick<Rule, "becomes">) {
  if (typeof becomes === "boolean")
    return t(becomes ? "databases.checked" : "databases.notChecked");
  return optionOf(property, becomes)?.name ?? null;
}

const isIt = ({ becomes }: Rule, value: StoredValue | null) =>
  typeof becomes === "boolean" ? becomes === (value === true) : becomes === value;

/**
 * What else a row holds because it was given some values, by Property: what the rules of
 * these set, one after the other, and the Dates that then get today. `held` is what the row
 * holds with what it was given, `given` names all that someone gave it now, which no rule
 * changes, and `changed` those of them that are another value than before. Each Property is
 * set by one rule at most, so rules that lead to each other come to an end.
 */
export function followingFrom(
  setup: Properties,
  {
    held,
    given,
    changed,
    today,
    homeOf,
    isNew = false,
  }: Parameters<typeof todayIn>[1] & {
    /** Without it every Page that a rule links to counts as there. */
    homeOf?: HomeOf | undefined;
  },
): GivenValues {
  const all = propertiesOf(setup);
  const next: GivenValues = {};
  const isSet = new Set(given);
  const others = new Set(changed);
  const now = (id: string): StoredValue | null =>
    id in next ? (next[id] ?? null) : (held[id] ?? null);
  // Grows by each Property that a rule gives another value.
  for (const id of others) {
    const property = all.find((each) => each.id === id);
    const rule = property?.rules?.find((each) => isIt(each, now(id)));
    if (!property || !rule || !takesRules(property)) continue;
    for (const { property: other, to } of setsOf(setup, rule, homeOf)) {
      if (!other || to === undefined || isSet.has(other.id)) continue;
      // What a Template says of a new row stays.
      if (isNew && held[other.id] !== undefined) continue;
      isSet.add(other.id);
      const value = givenBy(to, now(other.id), today);
      if (sameValue(value, now(other.id))) continue;
      next[other.id] = value;
      others.add(other.id);
    }
  }
  const holds = Object.entries({ ...held, ...next }).filter(([, value]) => value !== null);
  const days = todayIn(setup, {
    held: Object.fromEntries(holds) as RowValues,
    given: isSet,
    changed: others,
    today,
    isNew,
  });
  return { ...next, ...days };
}

/** One rule for each value, and none that names no Property twice. */
export const tidyRules = (rules: readonly Rule[]): Rule[] =>
  rules.filter((one, at) => rules.findIndex(({ becomes }) => becomes === one.becomes) === at);

/**
 * Why a Property can't have this rule, or null. As with a Button, what was deleted is no
 * reason: it is skipped for as long as it is.
 */
export function ruleTrouble(
  setup: Properties,
  property: Property,
  { becomes, sets }: Rule,
): string | null {
  if (!takesRules(property)) return t("databases.rules.onlyThese");
  const isValue = hasOptions(property.type)
    ? property.options?.some(({ id }) => id === becomes)
    : typeof becomes === "boolean";
  if (!isValue) return t("databases.rules.noSuchValue", { property: property.name });
  if (sets.some((each) => each.property === property.id)) {
    return t("databases.rules.itself", { property: property.name });
  }
  if (new Set(sets.map((each) => each.property)).size < sets.length) {
    return t("databases.rules.twice");
  }
  return sets.map((each) => setTrouble(setup, each)).find((trouble) => trouble !== null) ?? null;
}

/** "Finished to today and Who to nothing" */
export const ruleSetInWords = (
  property: Property,
  to: ButtonSet["to"],
  around?: Pick<Around, "titleOf">,
): string =>
  setsToday(to)
    ? to.plus
      ? t(to.plus < 0 ? "databases.rules.toDaysAgo" : "databases.rules.toDaysOn", {
          property: property.name,
          count: Math.abs(to.plus),
        })
      : t("databases.buttons.toToday", { property: property.name })
    : setInWords(property, to, around);

/** "When it becomes Done: Finished to today"; "" for a Property without rules that do something. */
export function rulesInWords(
  property: Property,
  properties: readonly Property[],
  around?: Pick<Around, "titleOf">,
): string {
  const said = (property.rules ?? []).flatMap((rule) => {
    const value = becomesInWords(property, rule);
    const sets = setsOf({ properties: [...properties] }, rule).flatMap(({ property: of, to }) =>
      of && to !== undefined ? ruleSetInWords(of, to, around) : [],
    );
    return value === null || sets.length === 0
      ? []
      : t("databases.rules.sets", { value, sets: setsInWords(sets) });
  });
  return said.join("; ");
}

/** The Properties of a row that a rule sets while it holds these values, by their ids. */
export const setByRules = (setup: Properties, held: RowValues): Set<string> =>
  new Set(
    propertiesOf(setup).flatMap(
      (property) =>
        property.rules
          ?.filter((rule) => takesRules(property) && isIt(rule, held[property.id] ?? null))
          .flatMap(({ sets }) => sets.map((set) => set.property)) ?? [],
    ),
  );
