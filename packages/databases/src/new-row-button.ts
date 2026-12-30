// A button for new rows in a Page's text: what it asks for, what stands in each field
// before anybody typed, and what the row gets of it. Each field is read as Quick note's.

import {
  pageTitle,
  titleColumn,
  type DatabaseSetup,
  type Day,
  type NewRowSettings,
  type Page,
  type Property,
  type QuickValue,
  type RowValues,
  type StoredValue,
} from "@loom/contract";
import { t } from "@loom/language";
import { hasOptions, optionOf, settled } from "./options.ts";
import { newProperty, propertiesOf, titleNameOf } from "./properties.ts";
import { isQuick, quickEntryOf, quickProperties, readQuickValue } from "./quick-entry.ts";
import { valueToEdit } from "./values.ts";

type Setup = Pick<DatabaseSetup, "properties" | "views" | "quickEntry" | "titleName">;

/** The rows' title as one more to ask for: a text, by the id `titleColumn`. */
export const askedTitle = (setup: Pick<DatabaseSetup, "titleName">): Property =>
  newProperty({ name: titleNameOf(setup), type: "text" }, -1, () => titleColumn);

/** All that such a button can ask for: the title first, then the others in the Database's order. */
export const newRowProperties = (setup: Setup): Property[] => [
  askedTitle(setup),
  ...quickProperties(setup),
];

/**
 * What it asks for, in order: the ones that were picked, or else the title and what Quick
 * note asks for. One that is deleted by now, or of another type, is passed over.
 */
export function newRowAsks(setup: Setup, { asks }: Pick<NewRowSettings, "asks">): Property[] {
  if (!asks) return [askedTitle(setup), ...quickEntryOf(setup)];
  const there = new Map(
    propertiesOf(setup)
      .filter(isQuick)
      .map((each) => [each.id, each]),
  );
  return asks.flatMap((id) => (id === titleColumn ? askedTitle(setup) : (there.get(id) ?? [])));
}

/** What it says: its own words, or else which Database gets the row. */
export const newRowLabel = (
  { label }: Pick<NewRowSettings, "label">,
  database: Pick<Page, "title">,
): string => label.trim() || t("shell.newIn", { place: pageTitle(database) });

/**
 * What stands in a field at first: what its Template `held`, or for a Date today and for a
 * Status the one every new row has.
 */
export function newRowStart(property: Property, held: RowValues, today: Day): QuickValue {
  const { id, name, type } = property;
  const value = settled(property, held[id] ?? (type === "date" ? today : null));
  const option = hasOptions(type) ? optionOf(property, value) : undefined;
  return {
    property: id,
    name,
    words: option?.name ?? (type === "date" ? String(value) : valueToEdit(property, value)),
    ...(option ? { option: option.id } : {}),
  };
}

/** What the new row is made of. One that was emptied is empty in the row too, whatever the Template held. */
export function newRowGiven(
  asks: readonly Property[],
  typed: Readonly<Record<string, QuickValue>>,
  held: RowValues,
  today: Day,
): { title: string; values: Record<string, StoredValue | null> } {
  const values: Record<string, StoredValue | null> = {};
  let title = "";
  for (const property of asks) {
    const start = newRowStart(property, held, today);
    const is = typed[property.id] ?? start;
    if (property.id === titleColumn) {
      title = is.words.trim();
      continue;
    }
    const read = readQuickValue(property, is, today);
    if ("trouble" in read) continue;
    if (read.value !== null || start.words !== "") values[property.id] = read.value;
  }
  return { title, values };
}
