// A Formula as an agent writes and reads it: the same line the person sees, by today's
// names, and the same words for what is wrong with it.

import type { PropertyType } from "@loom/contract";
import { formulasAmong, typeGiven, type NamedDatabase } from "@loom/databases";
import { functions } from "@loom/formula";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent } from "./content.ts";

/** How one is written, for the tool that has to know. */
export const howFormulas = `A Formula is one line that looks like Excel and is worked out for each row, never typed into one: Properties in brackets, [Price]*[Amount]; [Title] is the row's title. Text and the names of values go in quotes, [Status]="Done". The signs are + - * / ^ % & = <> < > <= >=, numbers have a point, values are parted by commas. It gives one kind of value: Number, Text, Date, Checkbox or Pages. TODAY() is the day it is where Loom runs, any other DATE(2026,12,31); days can be added to a date, and one date taken from another: AND([Due]<TODAY(),NOT([Paid])), [Due]-TODAY(). An empty value gives an empty one. Its functions work as in Excel: ${functions.map(({ name }) => name).join(", ")}. It can read other Formulas, never itself, and through a Pages Property with \`linksTo\` this same Database also the Properties of the rows it links to, [Blocked by].[Hours], as a list that a function has to make one value of. Only a line that works is kept.`;

/** The Formula an agent wrote, as it is kept, and what it gives; or why it doesn't work, at which letters. */
export function formulaGiven(
  line: string,
  which: string,
  database: NamedDatabase,
  property?: string,
): { formula: string; gives: PropertyType } {
  const read = formulasAmong([database]).read(line, { database: database.id, property });
  if (read.problem) {
    const { from, to, message } = read.problem;
    const { line: said } = read;
    // Of a line that is too long, what comes around the letters is enough.
    const [before, after] = [said.slice(Math.max(0, from - 200), from), said.slice(to, to + 200)];
    throw new ToolRefusal(
      `${which}: this Formula doesn't work. What is wrong stands between « and ».\n${asContent(
        `${before}«${said.slice(from, Math.min(to, from + 200))}»${after}\n${message}`,
      )}`,
    );
  }
  return { formula: read.formula.stored, gives: typeGiven(read.formula) };
}
