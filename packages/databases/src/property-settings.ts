// What a Property can be set to beside its name and type. Each setting has one entry here:
// which Properties take it, what it is without one, how it is tidied, why it is refused, what
// it names and how it is said. Whoever compares, applies, restores, undoes or words a setting
// goes through this table, so a new one is done once it has its schema (`propertySettings` of
// `@loom/contract`), its entry and the control that sets it.

import {
  propertyKind,
  propertySettings,
  type DatabaseSetup,
  type LeftAlone,
  type Property,
  type PropertyKind,
  type PropertySettings,
  type PropertyType,
} from "@loom/contract";
import { namedIn, valuesNamedIn } from "@loom/formula";
import { t } from "@loom/language";
import { isWorkedOut, setTrouble } from "./buttons.ts";
import { takesFill } from "./fill.ts";
import { tidyPrefix } from "./numbers.ts";
import { isMirror } from "./properties.ts";
import { remindersInWords } from "./reminder-words.ts";
import { tidyReminders } from "./reminders.ts";
import { ruleTrouble, takesRules, tidyRules } from "./rules.ts";
import { tidyTodayWhen, todayWhenTrouble } from "./today-when.ts";

/** All that a Property has but what it is known by and what its values are: each needs an entry below. */
export type SettingField = Exclude<
  keyof Property,
  "id" | "position" | "name" | "type" | "deleted" | "options" | "mirrors" | "was"
>;

/** A Property, or a value one can have, that something goes by. */
export interface Needed {
  property: string;
  value?: string;
}

type Takes = Pick<Property, "type" | "mirrors">;

interface About {
  setup: Pick<DatabaseSetup, "properties">;
  property: Property;
  /** What its values are, a Formula's by what it gives. */
  shown: () => PropertyType;
}

interface Setting<Value> {
  /** What it is where a Property has none, which is kept as nothing at all. */
  none: Value;
  takes: (property: Takes) => boolean;
  /** Of a Formula that takes it: what that has to give for it to mean anything. */
  gives?: PropertyType;
  /** Why this one doesn't take it, for the person. */
  refused: (property: Takes) => string;
  /** As it is kept, whatever way it was asked for. */
  tidy?: (value: NonNullable<Value>) => Value;
  /** Why it can't be this, or null, as far as its own Database tells. What the rest of Loom says to it, the server knows. */
  trouble?: (value: NonNullable<Value>, about: About) => string | null;
  /** What of an old one still has a place, once it is brought back. */
  fitting?: (value: NonNullable<Value>, about: Omit<About, "shown">) => Value;
  /** The same without Properties that were taken back, which it may name until they are there again. */
  without?: (value: NonNullable<Value>, isThere: (id: string) => boolean) => Value;
  /** What an Undo leaves where it is because of this (docs/adr/0008). `own` is the id of its Property. */
  needs?: (value: NonNullable<Value>, own: string) => Needed[];
  /** What was done, in words: "Changed how Price looks". */
  did: (value: Value, names: { property: string; titleOf: (pageId: string) => string }) => string;
  /** What is named where it stays as it is. */
  left: Extract<
    LeftAlone["what"],
    "limit" | "look" | "formula" | "sets" | "remind" | "today-when" | "rules" | "fill" | "hidden"
  >;
}

const limit = {
  takes: (property: Takes) => property.type === "pages" && !isMirror(property),
  refused: (property: Takes) =>
    t(isMirror(property) ? "refused.databases.otherSideLimit" : "refused.databases.limitType"),
  left: "limit",
} as const;

const look = {
  none: null,
  // A Formula keeps its own while it gives something else.
  takes: ({ type }: Takes) => type === "number" || type === "formula",
  gives: "number",
  refused: () => t("refused.databases.lookType"),
  did: (_: unknown, { property }: { property: string }) => t("databases.did.looks", { property }),
  left: "look",
} as const;

/** In the order they are changed: what goes by another one comes after it. */
const settings: { [Field in SettingField]: Setting<PropertySettings[Field]> } = {
  linksTo: {
    ...limit,
    none: null,
    did: (to, { property, titleOf }) =>
      to === null
        ? t("databases.did.linksToAny", { property })
        : t("databases.did.linksTo", { property, database: titleOf(to) }),
  },
  single: {
    ...limit,
    none: false,
    did: (to, { property }) =>
      t(to ? "databases.did.linksToOne" : "databases.did.linksToSeveral", { property }),
  },
  // It names a Date, which may go all the same: then it counts for nothing (docs/adr/0025).
  sprints: {
    ...limit,
    none: null,
    did: (to, { property }) =>
      t(to === null ? "databases.did.noSprints" : "databases.did.sprints", { property }),
  },
  look,
  decimals: look,
  bar: look,
  prefix: {
    none: null,
    takes: ({ type }) => type === "id",
    refused: () => t("refused.databases.prefixType"),
    tidy: tidyPrefix,
    did: look.did,
    left: "look",
  },
  formula: {
    none: "",
    takes: ({ type }) => type === "formula",
    refused: () => t("refused.databases.lineType"),
    needs: (line) => [...namedIn(line).map((property) => ({ property })), ...valuesNamedIn(line)],
    did: (_, { property }) => t("databases.did.formula", { property }),
    left: "formula",
  },
  sets: {
    none: [],
    takes: ({ type }) => type === "button",
    refused: () => t("refused.databases.setsType"),
    trouble: (sets, { setup, property }) => {
      if (new Set(sets.map((each) => each.property)).size < sets.length) {
        return t("refused.databases.setsTwice");
      }
      return firstTrouble(sets, property.sets, (each) => setTrouble(setup, each));
    },
    fitting: (sets, { setup }) => sets.filter((each) => setTrouble(setup, each) === null),
    without: (sets, isThere) => sets.filter(({ property }) => isThere(property)),
    needs: neededBySets,
    did: (_, { property }) => t("databases.did.sets", { property }),
    left: "sets",
  },
  remind: {
    none: [],
    takes: ({ type }) => type === "date" || type === "formula",
    gives: "date",
    refused: () => t("refused.databases.remindType"),
    tidy: tidyReminders,
    trouble: (reminders, { property, shown }) => {
      if (shown() !== "date") return t("refused.databases.remindType");
      return property.type === "formula" && reminders.some((each) => "minutes" in each)
        ? t("refused.databases.remindMinutes")
        : null;
    },
    did: (to, { property }) =>
      to.length > 0
        ? t("databases.did.reminds", { property, when: remindersInWords(to) })
        : t("databases.did.remindsNoMore", { property }),
    left: "remind",
  },
  todayWhen: {
    none: null,
    takes: ({ type }) => type === "date",
    refused: () => t("databases.today.onlyDates"),
    tidy: tidyTodayWhen,
    trouble: (when, { setup, property }) => todayWhenTrouble(setup, property, when),
    fitting: ({ made, changed }, { setup, property }) => ({
      made,
      changed: changed.filter(
        (each) => todayWhenTrouble(setup, property, { made, changed: [each] }) === null,
      ),
    }),
    without: ({ made, changed }, isThere) => ({ made, changed: changed.filter(isThere) }),
    needs: ({ changed }) => changed.map((property) => ({ property })),
    did: (to, { property }) =>
      t(to === null ? "databases.did.noToday" : "databases.did.today", { property }),
    left: "today-when",
  },
  rules: {
    none: [],
    takes: takesRules,
    refused: () => t("databases.rules.onlyThese"),
    trouble: (rules, { setup, property }) =>
      tidyRules(rules).length < rules.length
        ? t("refused.databases.rulesTwice")
        : firstTrouble(rules, property.rules, (each) => ruleTrouble(setup, property, each)),
    fitting: (rules, { setup, property }) =>
      rules.flatMap((rule) => {
        const sets = rule.sets.filter((each) => setTrouble(setup, each) === null);
        return ruleTrouble(setup, property, { ...rule, sets }) === null ? [{ ...rule, sets }] : [];
      }),
    without: (rules, isThere) =>
      rules.map((rule) => ({
        ...rule,
        sets: rule.sets.filter(({ property }) => isThere(property)),
      })),
    needs: (rules, own) => [
      ...rules.map(({ becomes }) => ({ property: own, value: String(becomes) })),
      ...rules.flatMap(({ sets }) => neededBySets(sets)),
    ],
    did: (_, { property }) => t("databases.did.rules", { property }),
    left: "rules",
  },
  fill: {
    none: null,
    takes: takesFill,
    refused: () => t("refused.databases.fillType"),
    did: (to, { property }) =>
      t(to === null ? "databases.did.noFill" : "databases.did.fill", { property }),
    left: "fill",
  },
  hidden: {
    none: false,
    takes: () => true,
    refused: () => "",
    did: (to, { property }) =>
      t(to ? "databases.did.hidden" : "databases.did.shownAgain", { property }),
    left: "hidden",
  },
};

/** What is wrong with the first of several, but for those that a Property `had` already: they may stay. */
function firstTrouble<Each>(
  all: readonly Each[],
  had: readonly Each[] = [],
  troubleOf: (each: Each) => string | null,
): string | null {
  for (const each of all) {
    if (had.some((its) => sameSetting(its, each))) continue;
    const trouble = troubleOf(each);
    if (trouble !== null) return trouble;
  }
  return null;
}

function neededBySets(sets: NonNullable<Property["sets"]>): Needed[] {
  return sets.flatMap(({ property, to }) => [
    { property },
    // Whatever is no option's id is none that could go.
    ...(isWorkedOut(to) ? [] : [to].flat().map((value) => ({ property, value: String(value) }))),
  ]);
}

/** One entry, where which one it is only shows as it runs. */
const entryOf = (field: SettingField) => settings[field] as unknown as Setting<unknown>;

/** Every setting there is, in the order they are changed. */
export const settingFields = Object.keys(settings) as SettingField[];

export const isSetting = (field: string): field is SettingField =>
  Object.hasOwn(propertySettings.shape, field);

/** Whether it goes with the type of its Property, and comes back with that. */
export const isOfItsType = (field: string): boolean =>
  isSetting(field) && Object.hasOwn(propertyKind.shape, field);

/** Whether both say the same, whatever order what they hold by name is in. */
export function sameSetting(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const [mine, theirs] = [Object.entries(a), Object.entries(b)];
  return (
    mine.length === theirs.length &&
    mine.every(([key, value]) => sameSetting(value, (b as Record<string, unknown>)[key]))
  );
}

/** What a Property is set to, also where it has nothing of it. */
export const settingOf = <Field extends SettingField>(
  property: Pick<Property, Field>,
  field: Field,
): PropertySettings[Field] =>
  (property[field] as PropertySettings[Field] | undefined) ?? settings[field].none;

/** Whether that is what one without it has. */
export const isNoSetting = (field: SettingField, value: unknown): boolean =>
  sameSetting(value, entryOf(field).none);

/** A Property with one of its settings as this. */
export function withSetting<Its extends Partial<Property>>(
  property: Its,
  field: SettingField,
  value: unknown,
): Its {
  const { [field]: _was, ...others } = property;
  return (isNoSetting(field, value) ? others : { ...others, [field]: value }) as Its;
}

/** What a Property is and holds, without anything it is set to. */
export function withoutSettings(kind: PropertyKind): PropertyKind {
  const { type, options } = kind;
  return { type, ...(options ? { options } : {}) };
}

/** One as it is kept. */
export function tidySetting<Field extends SettingField>(
  field: Field,
  value: PropertySettings[Field],
): PropertySettings[Field] {
  const { tidy } = entryOf(field);
  return (value === null || !tidy ? value : tidy(value)) as PropertySettings[Field];
}

/** Whether a Property can be set to this at all: a Formula may take it and not show it. */
export const takesSetting = (property: Takes, field: SettingField): boolean =>
  settings[field].takes(property);

/** Whether it means anything for one whose values are of the type `shown`, which for a Formula is what it gives. */
export const showsSetting = (
  property: Takes,
  field: SettingField,
  shown: PropertyType,
): boolean => {
  const { takes, gives } = entryOf(field);
  return takes(property) && (gives === undefined || shown === gives);
};

/** Why a Property doesn't take it. */
export const notTaken = (property: Takes, field: SettingField): string =>
  settings[field].refused(property);

/** Why a Property that takes it can't be set to this, or null, as far as its Database tells. */
export const settingTrouble = (field: SettingField, value: unknown, about: About): string | null =>
  isNoSetting(field, value) ? null : (entryOf(field).trouble?.(value!, about) ?? null);

/** What of an old one a Property can be set to by now: what is gone for good is named by nothing any more. */
export function settingThatFits<Field extends SettingField>(
  field: Field,
  value: PropertySettings[Field],
  about: Omit<About, "shown">,
): PropertySettings[Field] {
  const { fitting } = entryOf(field);
  const isAsIs = !fitting || isNoSetting(field, value);
  return (isAsIs ? value : fitting(value!, about)) as PropertySettings[Field];
}

/** A Property whose settings name only the Properties that are there. */
export function settingsWithout(property: Property, isThere: (id: string) => boolean): Property {
  let left = property;
  for (const field of namingFields) {
    const value = property[field];
    if (value === undefined) continue;
    left = { ...left, [field]: entryOf(field).without!(value, isThere) };
  }
  return left;
}
const namingFields = settingFields.filter((field) => settings[field].without);

/** The Properties and values that a Property goes by. */
export const neededBySettings = (property: Property): Needed[] =>
  settingFields.flatMap((field) => {
    const value = property[field];
    return value == null ? [] : (entryOf(field).needs?.(value, property.id) ?? []);
  });

/** "Changed how Price looks" */
export const settingInWords = (
  field: SettingField,
  value: unknown,
  names: Parameters<Setting<unknown>["did"]>[1],
): string => entryOf(field).did(value, names);

/** What is named where one stays as it is. */
export const leftOfSetting = (field: SettingField) => settings[field].left;
