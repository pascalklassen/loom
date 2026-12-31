// What Claude fills in for each row by itself (docs/adr/0022): which Properties it can, and
// how what it answers becomes a value.

import type { Day, Property, PropertyType, StoredValue } from "@loom/contract";
import { t } from "@loom/language";
import { hasOptions, optionNamed } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { fittingValue, readValue } from "./values.ts";

/**
 * Whether one can be filled in by Claude: what a text can say, and can say nothing of. A
 * Status is never empty, an unticked Checkbox looks like an answer, and which Page is meant
 * no word says.
 */
export const takesFill = ({ type }: { type: PropertyType }): boolean =>
  ["text", "number", "date", "web", "choice", "tags"].includes(type);

/** Those that Claude fills in now. */
export const filledIn = (setup: { properties: readonly Property[] }): Property[] =>
  propertiesOf({ properties: [...setup.properties] }).filter(
    (property) => property.fill !== undefined && takesFill(property),
  );

/**
 * The value an answer comes to, as JSON gives it; null for none, and for what doesn't fit. Of
 * Tags those that there are count: Claude makes no new values.
 */
export function valueAnswered(property: Property, answer: unknown, today: Day): StoredValue | null {
  if (hasOptions(property.type)) {
    const ids = [answer]
      .flat()
      .flatMap((name) => (typeof name === "string" && optionNamed(property, name)?.id) || []);
    return fittingValue(property, property.type === "tags" ? ids : (ids[0] ?? null)) ?? null;
  }
  if (typeof answer === "number" && property.type === "number") {
    return fittingValue(property, answer) ?? null;
  }
  if (typeof answer !== "string" && typeof answer !== "number") return null;
  const read = readValue(property, String(answer), today);
  return "value" in read ? read.value : null;
}

/** "Claude fills it in: “The shop, by its name”"; "" for one that it doesn't. */
export function fillInWords({ type, fill }: Pick<Property, "type" | "fill">): string {
  if (!fill || !takesFill({ type })) return "";
  return fill.ask ? t("databases.holds.fillAs", { ask: fill.ask }) : t("databases.holds.fill");
}
