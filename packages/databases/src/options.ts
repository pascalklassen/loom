// The values the person set up for a Choice, Tags or a Status: their order, their
// names, and what a row holds once one of them is gone.

import {
  maxOptionName,
  type DatabaseSetup,
  type Option,
  type OptionColour,
  type Property,
  type PropertyType,
  type StatusPart,
  type StoredValue,
  statusParts,
} from "@loom/contract";
import { oneCalled } from "@loom/formula";
import { t } from "@loom/language";
import { takenBy } from "./names.ts";
import { placedAmong } from "./order.ts";

type WithOptions = Pick<Property, "type" | "options">;

/** What each part of a Status is called, whatever its statuses are. */
export const partName = (part: StatusPart): string => t(`databases.parts.${part}`);

/** What a colour of a value is called: "Green". */
export const optionColourName = (colour: OptionColour): string =>
  t(`databases.optionColors.${colour}`);

/** Whether the person gives its values colours: those of a Status have them by their part. */
export const takesColours = ({ type }: Pick<Property, "type">): boolean =>
  type === "choice" || type === "tags";

export const hasOptions = (type: PropertyType): boolean =>
  type === "choice" || type === "tags" || type === "status";

const rank = ({ part }: Option) => (part ? statusParts.indexOf(part) : 0);
const inOrder = (a: Option, b: Option) =>
  rank(a) - rank(b) || a.position - b.position || (a.id < b.id ? -1 : 1);

/** Those a row can have, in the person's order; a Status's part by part. */
export const optionsOf = ({ options = [] }: Pick<Property, "options">): Option[] =>
  options.filter(({ deleted }) => !deleted).toSorted(inOrder);

/** One of them. */
export const optionOf = (property: Pick<Property, "options">, id: unknown): Option | undefined =>
  property.options?.find((each) => each.id === id && !each.deleted);

/** The one that has this name. */
export const optionNamed = (
  property: Pick<Property, "options">,
  name: string,
): Option | undefined => oneCalled(optionsOf(property), name);

/** The Status of a Database: its rows are Tasks while it has one. */
export const statusOf = ({ properties }: Pick<DatabaseSetup, "properties">): Property | undefined =>
  properties.find(({ type, deleted }) => type === "status" && !deleted);

/** Why a value can't have this name, or null. `own` is the one that is renamed; an empty name is no trouble here. */
export function optionTrouble(name: string, property: WithOptions, own?: string): string | null {
  if (name.trim().length > maxOptionName)
    return t("databases.trouble.nameTooLong", { most: maxOptionName });
  const there = takenBy(name, optionsOf(property), own);
  if (!there) return null;
  const isStatus = property.type === "status";
  return t(isStatus ? "databases.trouble.statusThere" : "databases.trouble.valueThere", {
    name: there.name,
  });
}

/** The name, or with a number behind it the first that none has: "Read 2". */
export function freeOptionName(name: string, property: Pick<Property, "options">): string {
  let free = name;
  for (let count = 2; optionNamed(property, free); count += 1) free = `${name} ${count}`;
  return free;
}

/** Those it stands among: all of them, or a status's part. */
const beside = (property: Pick<Property, "options">, option: Option) =>
  optionsOf(property).filter(({ part, id }) => part === option.part && id !== option.id);

/** Whether a status is the last one of its part, which it can't leave. */
export const isLastOfPart = (property: Pick<Property, "options">, option: Option): boolean =>
  option.part !== undefined && beside(property, option).length === 0;

/** The position of one that goes after all others. */
export const positionAtEnd = ({ options = [] }: Pick<Property, "options">): number =>
  Math.max(-1, ...options.map(({ position }) => position)) + 1;

/**
 * The positions to change so that one stands in front of another, or with null
 * last, among those of its part: none where it does already.
 */
export function placed(
  property: Pick<Property, "options">,
  id: string,
  before: string | null,
): Map<string, number> {
  const option = optionOf(property, id);
  if (!option || before === id) return new Map();
  return placedAmong(beside(property, option), option, before, inOrder);
}

/** Which status Tasks get in place of one that goes: the first one left in its part. */
export function insteadOf(property: Pick<Property, "options">, id: string): string | null {
  const gone = property.options?.find((each) => each.id === id);
  if (!gone?.part) return null;
  return beside(property, gone)[0]?.id ?? null;
}

/**
 * What a row holds now for a Property that was changed under it: nothing that was
 * deleted, and in place of a status that is gone, or of none, another one.
 */
export function settled(property: WithOptions, value: StoredValue | null): StoredValue | null {
  switch (property.type) {
    case "choice":
      return optionOf(property, value) ? value : null;
    case "tags": {
      if (!Array.isArray(value)) return null;
      const left = value.filter((id) => optionOf(property, id));
      return left.length === value.length ? value : left.length > 0 ? left : null;
    }
    case "status":
      if (optionOf(property, value)) return value;
      return insteadOf(property, String(value)) ?? optionsOf(property)[0]?.id ?? null;
    default:
      return value;
  }
}

/**
 * What a row holds of a value that was settled, by all it held since someone gave it
 * one, the oldest first. So a value that is back is held again, and a Task whose own
 * status is still gone keeps the first one it got instead that is there.
 */
export function settledSince(
  property: WithOptions,
  held: readonly (StoredValue | null)[],
): StoredValue | null {
  const left = held.map((value) =>
    property.type === "status" && !optionOf(property, value) ? null : settled(property, value),
  );
  return left.find((value) => value !== null) ?? settled(property, held.at(-1) ?? null);
}

/** A value as it is shown: Tags in the person's order, and nothing that was deleted. */
export function heldValue(property: WithOptions, value: StoredValue | null): StoredValue | null {
  if (!hasOptions(property.type)) return value;
  if (property.type !== "tags") return optionOf(property, value) ? value : null;
  if (!Array.isArray(value)) return null;
  const left = optionsOf(property).flatMap(({ id }) => (value.includes(id) ? [id] : []));
  return left.length > 0 ? left : null;
}

/** What a new Property of this type starts with: a Status with a value for each part. */
export function startOf(type: PropertyType, newId: () => string): Pick<Property, "options"> {
  if (type === "status") {
    return {
      options: statusParts.map((part, position) => ({
        id: newId(),
        position,
        name: partName(part),
        part,
        deleted: false,
      })),
    };
  }
  return hasOptions(type) ? { options: [] } : {};
}

/**
 * Why a Pages Property can't be limited like this yet, or null: a link that is
 * there doesn't fit. `held` are the links of each row; `homeOf` says what a Page
 * is directly in, undefined for one that isn't there.
 */
export function limitTrouble(
  { linksTo, single }: Pick<Property, "linksTo" | "single">,
  held: readonly (readonly string[])[],
  { title, homeOf }: { title: string; homeOf: (pageId: string) => string | null | undefined },
): string | null {
  const isElsewhere = (id: string) => ![linksTo, undefined].includes(homeOf(id) as string);
  const elsewhere = linksTo ? held.filter((links) => links.some(isElsewhere)).length : 0;
  if (elsewhere > 0) {
    return t("databases.trouble.linksElsewhere", { title, count: elsewhere });
  }
  const several = single ? held.filter((links) => links.length > 1).length : 0;
  return several > 0 ? t("databases.trouble.linksToSeveral", { count: several }) : null;
}
