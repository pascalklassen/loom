// A button for new rows in a Page's text as an agent reads it and writes it: a block of the
// language "new-row", with the address of its Database and a line for each setting, by the
// names of the Properties. What a Session sees of it is as for a View (views-in-text.ts):
// one of a Database it doesn't see stays as it is, and says its settings by their ids.

import {
  isTemplate,
  newRowInText,
  pageAddressOf,
  pageIdFrom,
  titleColumn,
  type DatabaseSetup,
  type NewRowInText,
} from "@loom/contract";
import { isTitleNamed, newRowAsks, newRowProperties, sameName } from "@loom/databases";
import { newRowsIn, type NewRowAttrs } from "@loom/pages";
import type { ViewWords } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { whatIsWrong } from "../agents/wrong-input.ts";
import type { SeenDatabase } from "./views-in-text.ts";
import type { SessionTools } from "./session-tools.ts";

export const aboutNewRows =
  'A button that adds a row and asks for a few values first is a block in the language “new-row”: “database: /pages/<id>”, and if you like “label: "Add an expense"”, “asks: ["Amount", "Title"]”, in that order, and “template: "/pages/<id>"”, one of that Database that its rows start from. Only the person presses it.';

type Line = keyof NewRowInText;
const lineNames = Object.keys(newRowInText.shape) as Line[];

const noSuchLine = () =>
  new ToolRefusal(
    `A block in the language “new-row” is a button for new rows, and starts with “database: /pages/<id>”. Each further line is one of these with its value as JSON: ${lineNames.join(", ")}. For code, name another language.`,
  );

interface Around {
  /** A Database the Session sees; null for any other. */
  databaseOf: (id: string) => SeenDatabase | null;
  /** The same by its address, and refused as Read refuses it. */
  named: (address: string) => { database: string; setup: DatabaseSetup };
  /** The texts that have buttons already: what stands in one of them may stay. */
  there: () => readonly (Node | null)[];
}

const asText = (lines: ReadonlyMap<string, string>) =>
  [...lines].map(([name, value]) => `${name}: ${value}`).join("\n");

/** How the buttons of a text are said. */
export function newRowWords(
  { sight }: Pick<SessionTools, "sight">,
  { databaseOf, named, there }: Around,
): Pick<ViewWords, "writeNewRow" | "readNewRow"> {
  /** What was picked in one, by the names there are now. */
  const settingLines = (button: NewRowAttrs, { setup }: SeenDatabase): [Line, string][] => {
    const { label, asks, template } = button;
    const page = template === null ? undefined : sight.pages().find(({ id }) => id === template);
    const said: NewRowInText = {
      ...(label === "" ? {} : { label }),
      ...(asks ? { asks: newRowAsks(setup, button).map(({ name }) => name) } : {}),
      ...(page ? { template: pageAddressOf(page.id) } : {}),
    };
    return Object.entries(said).map(([name, value]) => [name as Line, JSON.stringify(value)]);
  };
  const linesOf = (button: NewRowAttrs): Map<string, string> => {
    const { database: id, ...settings } = button;
    const database = databaseOf(id);
    return new Map([
      ["database", pageAddressOf(id)],
      ...(database
        ? settingLines(button, database)
        : ([["kept", JSON.stringify(settings)]] satisfies [string, string][])),
    ]);
  };
  return {
    writeNewRow: (button) => asText(linesOf(button)),
    readNewRow: (text) => {
      const lines = linesIn(text);
      const address = lines.get("database");
      if (address === undefined) throw noSuchLine();
      const id = pageIdFrom(address);
      const standing = there()
        .flatMap((doc) => (doc ? newRowsIn(doc) : []))
        .filter((button) => button.database === id)
        .map((button) => ({ button, lines: linesOf(button) }));
      const same = standing.find((each) => asText(each.lines) === asText(lines));
      if (same) return same.button;
      const { database, setup } = named(address);
      if (lines.has("kept")) throw noSuchLine();
      /** A line that reads as in one that stands there is as it is kept in that, with whatever is gone by now. */
      const setting = <Name extends Line>(
        name: Name,
        given: (value: NonNullable<NewRowInText[Name]>) => NewRowAttrs[Name],
        without: NewRowAttrs[Name],
      ): NewRowAttrs[Name] => {
        const written = lines.get(name);
        if (written === undefined) return without;
        const like = standing.find((each) => each.lines.get(name) === written);
        return like ? like.button[name] : given(valueIn(name, written));
      };
      return {
        database,
        label: setting("label", (label) => label.trim(), ""),
        asks: setting("asks", (names) => asksGiven(names, setup), null),
        template: setting(
          "template",
          (given) => {
            const page = sight.page(given);
            if (isTemplate(page) && page.parentId === database) return page.id;
            throw new ToolRefusal(
              "`template` of a button is one of its own Database's Templates, by its address.",
            );
          },
          null,
        ),
      };
    },
  };
}

/** Whether a button reads otherwise once its Database is set up as `after`. */
export const newRowReadsOtherwise = (
  button: NewRowAttrs,
  { before, after }: { before: DatabaseSetup; after: DatabaseSetup },
): boolean => {
  const [was, is] = [before, after].map((setup) =>
    JSON.stringify(button.asks && newRowAsks(setup, button).map(({ name }) => name)),
  );
  return was !== is;
};

function asksGiven(names: readonly string[], setup: DatabaseSetup): string[] {
  const can = newRowProperties(setup);
  const ids = names.map((name) => {
    if (isTitleNamed(name, setup)) return titleColumn;
    const property = can.find((each) => each.id !== titleColumn && sameName(each.name, name));
    if (property) return property.id;
    throw new ToolRefusal(
      `A button can't ask for “${name}”. In this Database it can ask for ${can.map((each) => `“${each.name}”`).join(", ")}.`,
    );
  });
  return [...new Set(ids)];
}

/** Its lines by their names. */
function linesIn(text: string): Map<string, string> {
  const lines = new Map<string, string>();
  for (const line of text.split("\n").filter((each) => each.trim() !== "")) {
    const [, name = "", value = ""] = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/.exec(line) ?? [];
    if (!["database", "kept", ...lineNames].includes(name)) throw noSuchLine();
    lines.set(name, value);
  }
  return lines;
}

/** A line's value as JSON; words alone are those words. */
function valueIn<Name extends Line>(name: Name, written: string): NonNullable<NewRowInText[Name]> {
  let value: unknown = written;
  try {
    value = JSON.parse(written);
  } catch {
    // `label: Add an expense`, say.
  }
  const schema = newRowInText.shape[name];
  const asJson = schema.safeParse(value);
  // A label such as `2026` is words all the same.
  const read = asJson.success
    ? asJson
    : ((as) => (as.success ? as : asJson))(schema.safeParse(written));
  if (read.success && read.data !== undefined) return read.data as NonNullable<NewRowInText[Name]>;
  throw new ToolRefusal(
    `In a button for new rows, \`${name}\` needs a value as JSON.${read.success ? "" : `\n${whatIsWrong(read.error, schema)}`}`,
  );
}
