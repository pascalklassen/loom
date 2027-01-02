// A Formula as an agent writes and reads it: the same line the person sees, by today's
// names, and the same words for what is wrong with it.

import type { DatabaseSetup, PropertyType } from "@loom/contract";
import { formulasAmong, typeGiven, type NamedDatabase, type WorkedOut } from "@loom/databases";
import { functions, type Formulas } from "@loom/formula";
import { ToolRefusal } from "../agents/agent-tool.ts";
import { asContent } from "./content.ts";

/** How one is written, for the tool that has to know. */
export const howFormulas = `A Formula is one line that looks like Excel and is worked out for each row, never typed into one: Properties in brackets, [Price]*[Amount]; [Title] is the row's title. Text and the names of values go in quotes, [Status]="Done". The signs are + - * / ^ % & = <> < > <= >=, numbers have a point, values are parted by commas. It gives one kind of value: Number, Text, Date, Checkbox or Pages. A Text that is the name of a value of a Choice, a Status or Tags it reads is shown in the color of that value. TODAY() is the day it is where Loom runs, any other DATE(2026,12,31), its year always with four digits; days can be added to a date, and one date taken from another: AND([Due]<TODAY(),NOT([Paid])), [Due]-TODAY(). An empty value gives an empty one. Its functions work as in Excel: ${functions.map(({ name }) => name).join(", ")}. It can read other Formulas, never itself, and it follows links: [Spec].[Due date] reads the row that the Pages Property Spec links to, when that is limited by \`linksTo\` and \`single\`; without \`single\` it is a list. What links here is a list too, by the name of its Database, with nothing to set up: in a Database Specs, [Tasks] are the rows of Tasks that link to the spec by a Pages Property with \`linksTo\`, or [Tasks, Spec] and [Tasks, Epic] where there are two ways. ALL([Tasks]) is every row of the Database Tasks, whether anything links to it or not, by its name or its address, ALL([/pages/<id>]), so no row that links everything is needed: SUM(ALL([Tasks]).[Hours]), and those that go with this row SUM(FILTER(ALL([Tasks]).[Hours],ALL([Tasks]).[Month]=[Month])). A function has to make one value of a list: SUM([Tasks].[Hours]), COUNTIF([Tasks].[Status],"Done")/COUNTA([Tasks]), SUM(FILTER([Tasks].[Hours],[Tasks].[Status]<>"Done")). A link without \`linksTo\` can only be counted, and its titles read. Only a line that works is kept.`;

/** Where a Formula stands, or will: its Database, among all there are (`Databases.everyOne`). */
export interface FormulaHome {
  database: string;
  all: readonly NamedDatabase[];
}

/**
 * What is wrong with a line, as far as an agent may know: what is wrong with another
 * Formula it reads, or the way round back to it, can say names that it doesn't see.
 */
export function messageTold(
  { message, broken, loop = [] }: NonNullable<ReturnType<Formulas["read"]>["problem"]>,
  formulas: Formulas,
  all: readonly NamedDatabase[],
): string {
  const unseen = all.filter((each) => each.unseen !== undefined);
  const through = broken === undefined ? loop : [broken];
  const isTold = through.every((id) => {
    const { inAll } = formulas.namesOf(id);
    return unseen.every((each) => !inAll.has(each.id));
  });
  if (isTold) return message;
  return broken === undefined
    ? "It would read itself, by way of a Database this chat doesn't see."
    : "A Formula it reads doesn't work, because of something this chat doesn't see.";
}

/** A Formula of a Database as an agent reads it: its line, and what is wrong with it. */
export function formulaTold(
  { formulas, namesUnseen }: Pick<WorkedOut<DatabaseSetup>, "formulas" | "namesUnseen">,
  property: string,
): { line: string; problem?: string } {
  const { line, problem } = formulas.of(property);
  const unseen = namesUnseen(property);
  return {
    line: unseen.line ? "its line names Pages this chat doesn't see" : line,
    ...(problem && {
      problem: unseen.problem
        ? "something it reads that this chat doesn't see is gone or was changed"
        : problem.message,
    }),
  };
}

/** The Formula an agent wrote, as it is kept, and what it gives; or why it doesn't work, at which letters. */
export function formulaGiven(
  line: string,
  which: string,
  { database, all }: FormulaHome,
  property?: string,
): { formula: string; gives: PropertyType } {
  const formulas = formulasAmong(all);
  const read = formulas.read(line, { database, property });
  if (read.problem) {
    const { from, to } = read.problem;
    const message = messageTold(read.problem, formulas, all);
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
