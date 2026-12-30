// Claude's Try out: what one press of a Button would do and which reminders come, told
// without doing either. Only the person presses a Button, and a reminder goes to their
// phone, so this is how an agent sees whether what it set up does what they asked for.

import {
  counted,
  pageAddressOf,
  pageTitle,
  rowsIn,
  type DatabaseSetup,
  type Page,
  type Property,
  type RowValues,
} from "@loom/contract";
import {
  addDays,
  dayInWords,
  emptyButton,
  holdsValues,
  isDone,
  propertiesOf,
  setsOf,
  type GivenValues,
  type WorkedOut,
} from "@loom/databases";
import { loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { asContent, linkToPage } from "./content.ts";
import { linksSeen, propertyNamed, valueInList } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";

type Tools = Pick<SessionTools, "sight" | "databases" | "reminders" | "today">;

/** How many rows a press is told of, and how many messages. */
const pressedAtOnce = 20;
const messagesAtOnce = 40;
/** How many rows are named that no reminder comes for. */
const namedWithout = 10;

/** The Database that is tried out. */
interface Tried {
  page: Page;
  worked: WorkedOut<DatabaseSetup>;
  /** Those that were asked about, or all. */
  rows: readonly Page[];
}

export function tryOutTool(tools: Tools): AgentTool {
  const { sight, databases } = tools;
  return loomTool("try_out", {
    description:
      "Tells what a Database would do, without doing it: nothing is changed, and nobody is reminded. With `button`, what one press of that Button would set in each row as it is now, and what its Formulas would give then. With `reminders`, which reminders come in so many days, when and in which words, for which rows none comes and why, and whether they reach a device of the person's. Use it once you set up a Button or reminders, to see that they do what the person asked for, and when the person asks why one does something else or nothing. Only the person presses a Button.",
    readOnly: true,
    run: ({ database: address, button, reminders, rows: asked }) => {
      if (button === undefined && reminders === undefined) {
        throw new ToolRefusal("Say what to try out: `button`, `reminders` or both.");
      }
      const page = sight.page(address);
      const worked = databases.workedOut(page.id, { sees: sight.seeing() });
      if (!worked) throw new ToolRefusal("This Page is no Database.");
      const all = rowsIn(sight.pages(), page);
      const rows =
        asked?.map((each) => {
          const row = sight.page(each);
          if (all.some(({ id }) => id === row.id)) return row;
          throw new ToolRefusal(
            `“${pageTitle(row)}” (${pageAddressOf(row.id)}) is no row of this Database.`,
          );
        }) ?? all;
      const tried = { page, worked, rows };
      return {
        text: [
          ...(button === undefined ? [] : [pressed(tools, tried, button)]),
          ...(reminders === undefined ? [] : [reminded(tools, tried, reminders)]),
        ].join("\n\n"),
        pages: [{ id: page.id, title: pageTitle(page) }],
      };
    },
  });
}

/** What one press would do to each row. */
function pressed({ sight, databases }: Tools, { page, worked, rows }: Tried, name: string): string {
  const button = propertyNamed(propertiesOf(worked.setup), name);
  if (button.type !== "button") throw new ToolRefusal(`${button.name} is no Button.`);
  const linkOf = linksSeen(sight);
  const held = databases.valuesOfRows(page.id);
  const told = rows.slice(0, pressedAtOnce).map((row) => {
    const press = databases.wouldPress({ page: row.id, propertyId: button.id });
    if (press.is === "empty") return { row, words: "nothing" };
    if (press.is === "done") {
      return { row, words: "nothing, as it holds all of it already: the Button shows as done" };
    }
    const after = databases.workedOut(page.id, {
      sees: sight.seeing(),
      held: new Map(held).set(row.id, holding(held.get(row.id), press.values)),
    })!;
    const changes = propertiesOf(worked.setup)
      .filter(holdsValues)
      .flatMap((property) => {
        const [was, now] = [worked, after].map(
          (each) => valueInList(each, property, row.id, linkOf) || "empty",
        );
        return was === now ? [] : [`${property.name} from ${was} to ${now}`];
      });
    return { row, words: changes.join("; ") || "nothing that shows" };
  });
  const isEmpty = setsOf(worked.setup, button).every(({ to }) => to === undefined);
  const skipped = setsOf(worked.setup, button).flatMap(({ property, skipped: why }) =>
    why ? [`- ${property?.name ?? "A Property"} ${why}`] : [],
  );
  const more = rows.length - told.length;
  return [
    `One press of ${button.name} now would do this. Nothing was pressed.`,
    asContent(
      [
        ...skipped,
        ...(isEmpty ? [`- Nothing in any row. ${emptyButton(button)}`] : []),
        ...(isEmpty ? [] : told.map(({ row, words }) => `- ${linkToPage(row)}: ${words}`)),
      ].join("\n") || "- There is no row yet to press it in.",
    ),
    ...(more > 0 && !isEmpty ? [`And ${counted(more, "more row")}: name some in \`rows\`.`] : []),
  ].join("\n");
}

/** What a row would hold; an emptied Property holds nothing. */
const holding = (values: RowValues = {}, set: GivenValues): RowValues =>
  Object.fromEntries(
    Object.entries({ ...values, ...set }).flatMap(([id, to]) => (to === null ? [] : [[id, to]])),
  );

/** Which reminders come, and for which rows none does. */
function reminded(
  { reminders, today }: Tools,
  { page, worked, rows }: Tried,
  days: number,
): string {
  const { setup } = worked;
  const dates = propertiesOf(setup).filter(({ remind = [] }) => remind.length > 0);
  if (dates.length === 0) {
    return "No Property of this Database reminds of its day: change_database sets that up with `remind`.";
  }
  const until = addDays(today(), days);
  const coming = reminders.coming(page.id, until);
  if (!coming) {
    return "None comes: nothing is reminded of in a Template or in a closed Workspace.";
  }
  const about = new Map(rows.map((row) => [row.id, row]));
  const messages = coming.filter((each) => each.rows.some((id) => about.has(id)));
  const listed = messages.slice(0, messagesAtOnce).map(({ moment, title, rows: of }) => {
    const [day, time] = moment.split("T");
    const links = of.flatMap((id) => about.get(id) ?? []).map(linkToPage);
    return `- ${dayInWords(day!, today())} (${day}) at ${time}: “${title}”, for ${links.join(", ")}`;
  });
  const more = messages.length - listed.length;
  const without = dates.flatMap((date) => {
    const has = new Set(
      messages.filter(({ propertyId }) => propertyId === date.id).flatMap((each) => each.rows),
    );
    return whyNone(
      { worked, rows: rows.filter(({ id }) => !has.has(id)) },
      { date, today: today(), until },
    );
  });
  const devices = reminders.devices();
  return [
    `These reminders come until ${until} if nothing changes. None was sent.`,
    asContent([...(listed.length > 0 ? listed : ["- None."]), ...without].join("\n")),
    ...(more > 0 ? [`And ${counted(more, "more reminder")}.`] : []),
    devices > 0
      ? `Each goes to ${counted(devices, "device")} of the person's with notifications on, and stays in an open Loom until they have seen it.`
      : "No device of the person's has notifications on, so each shows only in an open Loom, until they have seen it. They turn notifications on in Loom's Settings, on the device itself.",
  ].join("\n");
}

/** Why no reminder of a Date comes for these rows, a line for each reason. */
function whyNone(
  { worked: { setup, valuesOf }, rows }: Pick<Tried, "worked" | "rows">,
  { date, today, until }: { date: Property; today: string; until: string },
): string[] {
  const why = (row: Page): string => {
    const values = valuesOf(row.id);
    const day = values[date.id];
    if (typeof day !== "string") return "they have no day there";
    if (isDone(setup, values)) return "they are done";
    if (day < today) return "their day is over";
    const first = Math.max(...(date.remind ?? []).map(({ before }) => before));
    return addDays(day, -first) > until ? "it comes later" : "its time is over";
  };
  return [...Map.groupBy(rows, why)].map(([reason, all]) => {
    const more = all.length - namedWithout;
    const named = all.slice(0, namedWithout).map(linkToPage).join(", ");
    return `- None by ${date.name}, as ${reason}: ${named}${more > 0 ? ` and ${more} more` : ""}`;
  });
}
