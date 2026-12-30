// Claude's Import: rows of a Database out of a CSV file it was given, by the rules and
// with the act of the window's "Import…". Without `columns` it only looks: what is in
// each column, where Loom would put it, and what the file leaves open. What doesn't fit
// is never dropped by itself, only once the agent has said what becomes of it.

import { isDeepStrictEqual } from "node:util";
import {
  maxCsvBytes,
  rowsIn,
  type CsvPicks,
  type CsvTarget,
  type DatabaseSetup,
  type LoomToolInput,
  type Page,
  type ToolPageChange,
} from "@loom/contract";
import {
  comparedIn,
  csvImportOf,
  csvPlan,
  csvText,
  importableIn,
  isTitleNamed,
  misfitsCounted,
  newForColumn,
  propertiesOf,
  readCsv,
  rowsCounted,
  sameName,
  titleForCsv,
  titleNameOf,
  typeNames,
  whatComes,
  type CsvPlan,
  type CsvTable,
  type RowsThere,
} from "@loom/databases";
import { docOf } from "@loom/pages/markdown";
import { loomTool, ToolRefusal, type AgentTool, type ToolAnswer } from "../agents/agent-tool.ts";
import { rowsFollow } from "./change-database.ts";
import { asContent, oneLine } from "./content.ts";
import { propertiesForAgent, propertyNamed } from "./row-values.ts";
import { answered, asTitle, inOneGo, part, type SessionTools } from "./session-tools.ts";

type Asked = LoomToolInput<"import_csv">;
type AskedColumn = NonNullable<Asked["columns"]>[number];

/** How many cells show what is in a column, and how many that don't fit are named. */
const examplesShown = 3;
const misfitsShown = 20;

export function importCsvTool(tools: SessionTools): AgentTool {
  const { sight, imports, today } = tools;
  return loomTool("import_csv", {
    description: `Makes rows of a Database out of a CSV file, a line each: into the Database you name, or into a new one, which is called \`title\`. Use it for a CSV file the person sent, or one in this chat's Worktree, rather than \`create\` row by row. Call it without \`columns\` first: that makes nothing and tells you what is in each column, where Loom would put it and what the file leaves open. Then call it with \`columns\`. A line whose row is there already is passed over, so the same file can come again. All of a call is done or none. It doesn't ask the person first; they see the rows at once and can take them all back. Ask them where neither the file nor the Database tells you what a column means.`,
    readOnly: false,
    run: async (asked) => {
      const page = asked.database === undefined ? null : databaseIn(tools, asked.database);
      if (page && (asked.title !== undefined || asked.in !== undefined)) {
        throw new ToolRefusal(
          "`title` and `in` are for a new Database: leave them out, or `database`.",
        );
      }
      const { name, bytes } = await tools.files.contents(asked.file, maxCsvBytes);
      const read = csvText(bytes);
      if ("trouble" in read) throw new ToolRefusal(read.trouble);
      const header = readCsv(read.text).names;
      // From here on nothing waits, so the Database stays as it was looked at.
      const into: Into = page ? thereIn(tools, page) : { setup: { properties: [] }, there: [] };
      const file = { name, text: read.text, header };
      if (!asked.columns) {
        const last = page && imports.picks(page.id, header);
        return lookedAt(file, { asked, into, last, today: today() });
      }
      const table = readCsv(read.text, asked);
      const columns = targetsGiven(table, asked.columns, into.setup);
      const picks: CsvPicks = {
        ...waysIn(asked),
        columns,
        sameBy: asked.sameBy && comparedColumns(table, asked.sameBy, columns),
      };
      const plan = csvPlan(table, picks, { ...into, today: today() });
      refuseUndecided(table, plan, asked);
      if (plan.rows.length === 0) return { text: `Nothing was made. ${whatComes(plan)}` };

      const place = page ?? { ...sight.place(asked.in), title: titleOf(asked, name) };
      const before = page && {
        setup: tools.databases.setup(page.id),
        rows: tools.databases.valuesOfRows(page.id),
      };
      const made = part("The file", () =>
        inOneGo(tools, (pages) => {
          const did = imports.rowsInto(pages, {
            into: page ? { databaseId: page.id } : (place as Exclude<typeof place, Page>),
            ...csvImportOf(plan),
          });
          imports.remember(did.databaseId, { header, picks }, did.properties);
          tools.importedInto(did.databaseId);
          return did;
        }),
      );
      const setup = tools.databases.setup(made.databaseId)!;
      if (!before) {
        tools.known.set(made.databaseId, { title: titleOf(asked, name), text: docOf([]), setup });
      } else if (isDeepStrictEqual(tools.known.get(made.databaseId)?.setup, before.setup)) {
        rowsFollow(tools, page, setup, before.rows);
      }
      tools.wroteOn([made.databaseId]);
      return imported(tools, made, { plan, name, setup, isNew: page === null });
    },
  });
}

/** What rows come into: how it is set up, and what it holds. */
interface Into {
  setup: Pick<DatabaseSetup, "properties" | "titleName">;
  there: readonly RowsThere[];
}

function databaseIn({ sight }: SessionTools, address: string): Page {
  const page = sight.pageToChange(address);
  if (page.database) return page;
  throw new ToolRefusal("This Page is no Database.");
}

function thereIn({ databases, sight }: SessionTools, database: Page): Into {
  const held = databases.valuesOfRows(database.id);
  return {
    setup: databases.setup(database.id)!,
    there: rowsIn(sight.pages(), database).map(({ id, title }) => ({
      title,
      values: held.get(id) ?? {},
    })),
  };
}

const titleOf = ({ title }: Asked, fileName: string) => asTitle(title ?? titleForCsv(fileName));

type Ways = Omit<CsvPicks, "columns" | "sameBy">;
/** How the file is read, as far as the call says. */
const waysIn = ({ delimiter, namesIn, numbers, days, misfits }: Ways): Ways => ({
  delimiter,
  namesIn,
  numbers,
  days,
  misfits,
});

/** Where each column goes that the agent named; the others go nowhere. */
function targetsGiven(
  table: CsvTable,
  asked: readonly AskedColumn[],
  setup: Into["setup"],
): CsvTarget[] {
  const targets = table.names.map((): CsvTarget => null);
  const taken = new Set<string>();
  for (const { column, to, type, look } of asked) {
    const index = columnNamed(table, column);
    if (targets[index] !== null) {
      throw new ToolRefusal(`One column is named twice:\n${asContent(column)}`);
    }
    const target = targetGiven(setup, { to: to.trim(), type, look });
    const place = JSON.stringify(target);
    if (taken.has(place)) {
      throw new ToolRefusal(`Two columns can't go to the same place:\n${asContent(to)}`);
    }
    taken.add(place);
    targets[index] = target;
  }
  return targets;
}

function targetGiven(
  setup: Into["setup"],
  { to, type, look }: Pick<AskedColumn, "to" | "type" | "look">,
): CsvTarget {
  if (type === undefined && isTitleNamed(to, setup)) return "title";
  if (type === undefined) {
    if (propertiesOf(setup).every(({ name }) => !sameName(name, to))) {
      throw new ToolRefusal(
        `There is no such Property. Give its \`type\` to have it made, or name one that is there:\n${asContent([to, ...importableIn(setup).map(({ name }) => `- ${name}`)].join("\n"))}`,
      );
    }
    const { id, type: is, name } = propertyNamed(propertiesOf(setup), to);
    if (importableIn(setup).some((each) => each.id === id)) return { property: id };
    throw new ToolRefusal(
      `No column can go to a ${typeNames[is]} Property. Leave it out:\n${asContent(name)}`,
    );
  }
  if (to === "") throw new ToolRefusal("A Property needs a name.");
  const isSo = (name: string) => sameName(name, to);
  if ([titleNameOf(setup), ...propertiesOf(setup).map((each) => each.name)].some(isSo)) {
    throw new ToolRefusal(
      `There is a Property of this name already. Leave \`type\` out to fill it, or give the new one another name:\n${asContent(to)}`,
    );
  }
  return { new: { name: to, type, ...(look && type === "number" ? { look } : {}) } };
}

/** The columns that say whether a row is there already. */
function comparedColumns(
  table: CsvTable,
  asked: readonly string[],
  targets: readonly CsvTarget[],
): number[] {
  return asked.map((name) => {
    const index = columnNamed(table, name);
    if (targets[index] !== null) return index;
    throw new ToolRefusal(
      `Rows can only be compared by a column that goes somewhere:\n${asContent(name)}`,
    );
  });
}

function columnNamed({ names }: CsvTable, name: string): number {
  const exactly = names.indexOf(name);
  const index = exactly === -1 ? names.findIndex((each) => sameName(each, name)) : exactly;
  if (index !== -1) return index;
  throw new ToolRefusal(
    `The file has no such column. It has these:\n${asContent(names.map((each) => `- ${each}`).join("\n"))}`,
  );
}

/** Nothing is made while the file leaves something open. */
function refuseUndecided(table: CsvTable, plan: CsvPlan, { misfits }: Asked): void {
  if (plan.trouble !== null) throw new ToolRefusal(`Nothing was made. ${plan.trouble}`);
  if (plan.questions.length > 0) {
    throw new ToolRefusal(`Nothing was made. ${questionsInWords(plan)}`);
  }
  if (plan.misfits.length === 0 || misfits !== undefined) return;
  throw new ToolRefusal(
    `Nothing was made: ${misfitsCounted(plan.misfits.length)}. Say with \`misfits\` whether they are left empty or their rows left out, or have the columns go elsewhere.\n${asContent(misfitsInWords(table, plan))}`,
  );
}

const quoted = (cell: string) => `“${oneLine(cell)}”`;

function questionsInWords({ questions }: CsvPlan): string {
  const cells = questions.map(({ asks, example }) => `- \`${asks}\`: ${quoted(example)}`);
  return `The file doesn't say how these are meant, as every one like them can be read in two ways. Ask the person if you can't tell, and give what they say as \`numbers\` or \`days\`:\n${asContent(cells.join("\n"))}`;
}

function misfitsInWords({ names }: CsvTable, { misfits }: CsvPlan): string {
  const lines = misfits
    .slice(0, misfitsShown)
    .map(
      ({ line, column, cell, trouble }) =>
        `- Line ${line}, ${names[column]}: ${quoted(cell)}. ${trouble}`,
    );
  const more = misfits.length - lines.length;
  return [...lines, ...(more > 0 ? [`- And ${more} more.`] : [])].join("\n");
}

/** What is in a file and what would become of it: nothing is made. */
function lookedAt(
  file: { name: string; text: string; header: string[] },
  { asked, into, last, today }: { asked: Asked; into: Into; last: CsvPicks | null; today: string },
): ToolAnswer {
  const isOtherwise = asked.delimiter !== undefined || asked.namesIn !== undefined;
  // What goes by the columns counts only while they are the same ones.
  const kept = isOtherwise ? {} : (last ?? {});
  const given = Object.fromEntries(
    Object.entries(waysIn(asked)).filter(([, value]) => value !== undefined),
  );
  const picks: CsvPicks = { ...kept, ...given };
  const table = readCsv(file.text, picks);
  const plan = csvPlan(table, picks, { ...into, today });
  const suggested = plan.targets.flatMap((target, index) => {
    const column = table.names[index]!;
    if (target === null) return [];
    if (target === "title") return { column, to: titleNameOf(into.setup) };
    if ("new" in target) {
      const { name: to, type, look } = target.new;
      return { column, to, type, ...(look ? { look } : {}) };
    }
    return { column, to: into.setup.properties.find(({ id }) => id === target.property)!.name };
  });
  const sameBy = comparedIn(plan.targets, picks.sameBy);
  const again = {
    ...(asked.database === undefined ? { title: titleOf(asked, file.name) } : {}),
    columns: suggested,
    ...(picks.sameBy ? { sameBy: sameBy.map((index) => table.names[index]) } : {}),
    ...waysIn(picks),
  };
  const columns = table.names.map((name, index) => {
    const cells = [...new Set(table.rows.flatMap((row) => row.cells[index] || []))];
    const examples = cells.slice(0, examplesShown).map(quoted).join(", ") || "empty in every line";
    const looksLike = plan.targets[index] === null ? newForColumn(table, index, into.setup) : null;
    return `- ${oneLine(name)}: ${examples}${looksLike && cells.length > 0 ? ` (goes nowhere yet; a new Property for it would be: ${typeNames[looksLike.type]})` : ""}`;
  });
  const names =
    table.namesIn === null ? "without a line of names" : `under the names in line ${table.namesIn}`;
  const isAsLast = last !== null && !isOtherwise;
  return {
    text: [
      `Nothing is made yet. The file has ${rowsCounted(table.rows.length)} ${names}, with ${JSON.stringify(table.delimiter)} between the columns.`,
      ...(plan.trouble === null ? [] : [plan.trouble]),
      ...(plan.questions.length > 0 ? [questionsInWords(plan)] : []),
      asContent(
        [
          ...columns,
          ...(plan.trouble === null && plan.questions.length === 0
            ? [
                "",
                `With what stands below: ${whatComes(plan)}`,
                ...(plan.misfits.length > 0
                  ? [`${misfitsCounted(plan.misfits.length)}:`, misfitsInWords(table, plan)]
                  : []),
              ]
            : []),
          "",
          JSON.stringify(again),
        ].join("\n"),
      ),
      `The last line is what ${isAsLast ? "was picked for a file like this the last time" : "Loom would take by the names and the cells"}. Call import_csv again with it, changed where you know better.`,
    ].join("\n"),
  };
}

/** What came in, for the agent and for the chat. */
function imported(
  tools: SessionTools,
  { databaseId, properties }: { databaseId: string; properties: readonly { id: string }[] },
  {
    plan,
    name,
    setup,
    isNew,
  }: { plan: CsvPlan; name: string; setup: DatabaseSetup; isNew: boolean },
): ToolAnswer {
  const seen = tools.sight.pages();
  const page = seen.find(({ id }) => id === databaseId)!;
  const made = plan.columns.flatMap((column, index) =>
    "new" in column ? setup.properties.find(({ id }) => id === properties[index]!.id)! : [],
  );
  const change: ToolPageChange = {
    type: "imported",
    file: name,
    rows: plan.rows.length,
    there: plan.there,
    emptied: plan.leftOut > 0 ? 0 : plan.misfits.length,
    leftOut: plan.leftOut,
    properties: made.map((each) => ({ name: each.name, type: each.type })),
    ...(isNew ? { in: tools.places().of(page, seen) } : {}),
  };
  const worked = tools.databases.workedOut(databaseId, { sees: tools.sight.seeing() })!;
  const answer = answered(
    whatComes(plan).replace(/ comes? in/, " came in"),
    [{ page, change }],
    seen,
  );
  return { ...answer, text: `${answer.text}\n${asContent(propertiesForAgent(worked, seen))}` };
}
