// What the rows of a Database hold, as an agent gives it and reads it: by the
// names of the Properties, in words it can use again. Loom keeps ids.

import { randomUUID } from "node:crypto";
import {
  databaseOf,
  pageTitle,
  type Day,
  type DatabaseSetup,
  type LoomToolInput,
  type Page,
  type Property,
  type RowValues,
  type StoredValue,
  type ToolPage,
  type ToolPageChange,
} from "@loom/contract";
import {
  asLine,
  fits,
  fittingValue,
  nameTrouble,
  newSetup,
  propertiesOf,
  readValue,
  typeNames,
  valueInWords,
  type Condition,
} from "@loom/databases";
import { ToolRefusal } from "../agents/agent-tool.ts";
import type { Databases } from "../databases/databases.ts";
import { asContent, linkToPage } from "./content.ts";
import type { KnownValues } from "./known-pages.ts";

/** A value for one Property of a row. */
export interface Given {
  property: Property;
  value: StoredValue | null;
}

type GivenValue = string | number | boolean | null;

/** The Property of this name. A name that isn't there is answered with those that are. */
function propertyNamed(properties: readonly Property[], name: string): Property {
  const wanted = asLine(name).toLowerCase();
  const found = properties.find((each) => asLine(each.name).toLowerCase() === wanted);
  if (found) return found;
  if (properties.length === 0) throw new ToolRefusal("This Database has no Properties yet.");
  const names = properties.map((each) => `- ${each.name} (${typeNames[each.type]})`);
  throw new ToolRefusal(
    `This Database has no such Property. It has these:\n${asContent(names.join("\n"))}`,
  );
}

function valueGiven(property: Property, given: GivenValue, today: Day): StoredValue | null {
  const fitting = fittingValue(property, given);
  if (fitting !== undefined) return fitting;
  const read = readValue(property, String(given), today);
  if ("value" in read) return read.value;
  const { type, name } = property;
  throw new ToolRefusal(
    `A value doesn't fit its Property, which is a ${typeNames[type]}: ${read.trouble}\n${asContent(name)}`,
  );
}

/** Values as an agent gives them, for a row of this Database. */
export function valuesGiven(
  setup: DatabaseSetup,
  values: Readonly<Record<string, GivenValue>>,
  today: Day,
): Given[] {
  const properties = propertiesOf(setup);
  return Object.entries(values).map(([name, given]) => {
    const property = propertyNamed(properties, name);
    return { property, value: valueGiven(property, given, today) };
  });
}

type Where = NonNullable<LoomToolInput<"find">["where"]>;

/** Whether a row holds what all of these conditions ask for. */
export function rowsWhere(
  setup: DatabaseSetup,
  where: Where,
  today: Day,
): (values: RowValues) => boolean {
  const conditions = where.map(({ property: name, is, not, from, to }) => {
    const property = propertyNamed(propertiesOf(setup), name);
    if (is === undefined && not === undefined && from === undefined && to === undefined) {
      throw new ToolRefusal("Say what the values have to be, with `is`, `not`, `from` or `to`.");
    }
    const { type } = property;
    if ((from !== undefined || to !== undefined) && type !== "number" && type !== "date") {
      throw new ToolRefusal("`from` and `to` are for a Number or a Date.");
    }
    const read = (given: GivenValue | undefined) =>
      given === undefined ? undefined : valueGiven(property, given, today);
    const condition: Condition = {
      is: read(is),
      not: read(not),
      from: read(from) ?? undefined,
      to: read(to) ?? undefined,
    };
    return { id: property.id, condition };
  });
  return (values) => conditions.every(({ id, condition }) => fits(values[id] ?? null, condition));
}

/** A new Database with these Properties, as an agent names them. */
export function setupGiven(
  properties: readonly { name: string; type: Property["type"] }[],
): DatabaseSetup {
  const named: Property[] = [];
  for (const [index, { name: given, type }] of properties.entries()) {
    const name = asLine(given);
    const which = `Property ${index + 1}`;
    if (name === "") throw new ToolRefusal(`${which} needs a name.`);
    if (nameTrouble(name, named) !== null) {
      throw new ToolRefusal(
        `${which} can't be called that. No two share a name, none is called “Title”, and a name can't hold [ ] or ".`,
      );
    }
    named.push({ id: String(index), position: index, name, type, deleted: false });
  }
  return newSetup(named, randomUUID);
}

// -- for the agent to read

/** The longest text that a list of rows says whole; the row has all of it. */
const longestInList = 200;

/** A value as the agent can give it again. */
const asGiven = (value: StoredValue): string => (value === true ? "yes" : String(value));
const inList = (value: StoredValue): string => {
  const words = asGiven(value);
  return words.length > longestInList ? `${words.slice(0, longestInList)}…` : words;
};

/** "Author: Le Guin; Pages: 341", of all that a row holds. */
export function valuesInLine(setup: DatabaseSetup, values: RowValues): string {
  return propertiesOf(setup)
    .flatMap(({ id, name }) => (id in values ? [`${name}: ${inList(values[id]!)}`] : []))
    .join("; ");
}

/** All Properties of a row, one a line, the empty ones too. */
export function valuesAsList(setup: DatabaseSetup, values: RowValues): string {
  return propertiesOf(setup)
    .map(({ id, name, type }) => {
      const value = values[id];
      return `- ${name} (${typeNames[type]}): ${value === undefined ? "(empty)" : asGiven(value)}`;
    })
    .join("\n");
}

const line = (cells: readonly string[]) =>
  `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;

/** A Database's rows as Markdown's table: its head, then a line for each. */
export function rowsAsTable(
  setup: DatabaseSetup,
  rows: readonly Page[],
  valuesOf: (row: Page) => RowValues,
): { head: string; lines: string[] } {
  const properties = propertiesOf(setup);
  return {
    head: [
      line(["Title", ...properties.map(({ name }) => name)]),
      line(["Title", ...properties].map(() => "---")),
    ].join("\n"),
    lines: rows.map((row) => {
      const values = valuesOf(row);
      return line([
        linkToPage(row),
        ...properties.map(({ id }) => (id in values ? inList(values[id]!) : "")),
      ]);
    }),
  };
}

/**
 * What an agent knows of a row by then, empty values included. With `cut` it was
 * told in a list, which has only the start of a long text.
 */
export function knownValues(
  setup: DatabaseSetup,
  values: RowValues,
  { cut }: { cut: boolean },
): KnownValues {
  return new Map(
    propertiesOf(setup).flatMap(({ id }): [string, StoredValue | null][] => {
      const value = values[id] ?? null;
      const whole = !cut || value === null || asGiven(value).length <= longestInList;
      return whole ? [[id, value]] : [];
    }),
  );
}

// -- for the chat to show

type Edited = Extract<ToolPageChange, { type: "edited" }>;

/** Values as the chat says them, on whichever day it is read. */
export const valuesForChat = (given: readonly Given[]) =>
  given.flatMap(({ property, value }) =>
    value === null
      ? []
      : [{ property: property.name, type: property.type, value: valueInWords(property, value) }],
  );

export const changeForChat = (
  property: Property,
  from: StoredValue | null,
  to: StoredValue | null,
): NonNullable<Edited["values"]>[number] => ({
  property: property.name,
  type: property.type,
  from: valueInWords(property, from),
  to: valueInWords(property, to),
});

/** The Database a Page is a row of, for the chat; none for any other Page. */
export function rowOf(seen: readonly Page[], page: Page): Pick<ToolPage, "rowOf"> {
  const database = databaseOf(seen, page);
  return database ? { rowOf: { id: database.id, title: pageTitle(database) } } : {};
}

/** The setup of the Database a Page is in; undefined when it is no row. */
export function setupAround(
  databases: Databases,
  { parentId }: Pick<Page, "parentId">,
): DatabaseSetup | undefined {
  return (parentId !== null && databases.setup(parentId)) || undefined;
}
