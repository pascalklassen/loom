// What a Custom block is given to draw: the rows of a View, by names and in words.

import type { BlockRow, BlockRows, BlockValue } from "@loom/blocks";
import {
  emojiIn,
  pageTitle,
  type DatabaseSetup,
  type Day,
  type Page,
  type Property,
  type RowColour,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { sameName } from "@loom/formula";
import type { Gives } from "./formulas.ts";
import { heldValue, optionOf, optionsOf } from "./options.ts";
import { propertiesOf } from "./properties.ts";
import { withoutReminder } from "./dates.ts";
import { filesHeld, listIn, shownType, valueInWords } from "./values.ts";

export function blockRows({
  setup,
  rows,
  valuesOf,
  colourOf,
  titleOf,
  today,
  mayChange,
  mayAdd,
}: {
  setup: Pick<DatabaseSetup, "properties">;
  /** Those the View shows, in its order. */
  rows: readonly Pick<Page, "id" | "title" | "icon">[];
  /** With what the Formulas give. */
  valuesOf: (rowId: string) => RowValues;
  colourOf: (rowId: string) => RowColour | null;
  /** What a Page is called that a row links to. */
  titleOf: (pageId: string) => string;
  today: Day;
} & Pick<BlockRows, "mayChange" | "mayAdd">): BlockRows {
  const properties = propertiesOf(setup).filter(({ type }) => type !== "button");
  const inWords = { today, titleOf };
  return {
    today,
    mayChange,
    mayAdd,
    properties: Object.fromEntries(
      properties.map((property) => [
        property.name,
        { type: shownType(property), ...optionsTold(property) },
      ]),
    ),
    renamed: namesBefore(properties),
    rows: rows.map(({ id, title, icon }): BlockRow => {
      const held = valuesOf(id);
      const there = properties.flatMap((property) => {
        const value = heldValue(property, held[property.id] ?? null);
        return value === null ? [] : [{ property, value }];
      });
      return {
        id,
        title: pageTitle({ title }),
        // Its code draws words: it couldn't show one of Loom's own.
        icon: emojiIn(icon),
        color: colourOf(id),
        values: Object.fromEntries(
          there.map(({ property, value }) => [
            property.name,
            valueByName(property, value, titleOf),
          ]),
        ),
        words: Object.fromEntries(
          there.map(({ property, value }) => [
            property.name,
            valueInWords(property, value, inWords),
          ]),
        ),
        links: Object.fromEntries(
          there.flatMap(({ property, value }) =>
            shownType(property) === "pages" ? [[property.name, [...listIn(value)]]] : [],
          ),
        ),
      };
    }),
  };
}

function optionsTold(property: Property) {
  const options = optionsOf(property);
  return options.length === 0
    ? {}
    : { options: options.map(({ name, part }) => ({ name, ...(part ? { part } : {}) })) };
}

/** Options and Pages by what they are called; any other value as a row holds it. */
function valueByName(
  property: Property & Gives,
  value: StoredValue,
  titleOf: (pageId: string) => string,
): BlockValue {
  switch (shownType(property)) {
    case "choice":
    case "status":
      return optionOf(property, value)?.name ?? "";
    case "tags":
      return listIn(value).flatMap((id) => optionOf(property, id)?.name ?? []);
    case "pages":
      return listIn(value).map(titleOf);
    case "files":
      return filesHeld(value).map(({ name }) => name);
    case "date":
      return withoutReminder(String(value));
    case "id":
      return valueInWords(property, value);
    default:
      return Array.isArray(value) ? [...value] : value;
  }
}

/** A name that another Property has by now means that one. */
function namesBefore(properties: readonly Property[]): Record<string, string> {
  const before: Record<string, string> = {};
  for (const { name, was = [] } of properties) {
    for (const old of was) {
      if (!properties.some((each) => sameName(each.name, old))) before[old] ??= name;
    }
  }
  return before;
}
