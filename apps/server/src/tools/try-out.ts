// Claude's Try out: whatever it wants to see at work, it does on a copy that nobody sees
// (docs/adr/0012-agents-test-on-a-copy.md). And what one press of a Button would do and
// which reminders come it is told without doing either.

import {
  counted,
  day as aDay,
  firstDay,
  spanOf,
  pageAddressOf,
  pageTitle,
  rowsIn,
  type DatabaseSetup,
  type LoomToolInput,
  type Page,
  type Property,
  type RowValues,
  type ToolPage,
} from "@loom/contract";
import {
  addDays,
  dayInWords,
  emptyButton,
  holdsValues,
  isDone,
  momentsOf,
  propertiesOf,
  setsOf,
  type GivenValues,
  type WorkedOut,
} from "@loom/databases";
import { z } from "zod";
import type { AgentImage } from "../agents/agent.ts";
import { callTool, loomTool, ToolRefusal, type AgentTool } from "../agents/agent-tool.ts";
import { NoTrialError, type Trial } from "../trials/trials.ts";
import { asContent, linkToPage } from "./content.ts";
import { linksSeen, propertyNamed, valueInList } from "./row-values.ts";
import type { SessionTools } from "./session-tools.ts";

type Tools = Pick<SessionTools, "sight" | "databases" | "reminders" | "today">;

/** Loom's tools and all they work with, on a copy. */
interface OnCopy {
  tools: SessionTools;
  all: readonly AgentTool[];
}

export interface TryOutOptions {
  /** Has `work` done on a copy of what there is now, or on that of the last call. */
  onCopy<T>(goOn: boolean, work: (trial: Trial, on: OnCopy) => Promise<T>): Promise<T>;
}

type Step = NonNullable<LoomToolInput<"try_out">["steps"]>[number];

export const copyIsGone = "The copy of your last call is gone, as it is after ten minutes.";

/** How many rows a press is told of, and how many messages. */
const pressedAtOnce = 20;
const messagesAtOnce = 40;
/** How many rows are named that no reminder comes for. */
const namedWithout = 10;
/** How far ahead the days go in one step. */
const daysAhead = 366;
/** How much is told in all of what the steps answered, in letters. */
const longestAnswers = 60_000;

/** The Database that is tried out. */
interface Tried {
  page: Page;
  worked: WorkedOut<DatabaseSetup>;
  /** Those that were asked about, or all. */
  rows: readonly Page[];
}

export function tryOutTool(real: Tools, { onCopy }: TryOutOptions): AgentTool {
  return loomTool("try_out", {
    description:
      "Tries something out while the person's Pages stay as they are. With `steps` it takes a copy of all Pages and uses Loom's tools on that, as you say: make rows with made-up values, change values, set up a Database, press its Buttons, let days go by, then find and read what its Formulas, Views and totals give, and see how a Page looks there: `read` with `look` takes pictures of the copy. The person never sees the copy, and it goes away by itself. Do every test here: never put a test value into the person's own Pages, not even to take it out again. So you can also see what a change does before you make it, and check what you built. What works on the copy still has to be done for the person: take_over does its steps for them as they are, without your writing them out again. Without `steps` it tells what would happen in a Database as it is, and with them in the copy after them: with `button` what one press would set in each row, and what its Formulas would give then; with `reminders` which reminders come in so many days, when and in which words, for which rows none does and why, and whether they reach a device of the person's. Only the person presses a Button of theirs.",
    readOnly: true,
    run: async (asked) => {
      const { steps, goOn = false, button, reminders } = asked;
      if (!steps && !goOn && button === undefined && reminders === undefined) {
        throw new ToolRefusal("Say what to try out: `steps`, `button` or `reminders`.");
      }
      if (!steps && !goOn) return { text: look(real, asked), pages: aboutDatabase(real, asked) };
      try {
        return await onCopy(goOn, async (trial, on) => {
          const { said, isWhole, images } = await done(steps ?? [], trial, on);
          const looks = isWhole && (button !== undefined || reminders !== undefined);
          return {
            text: [
              "This was done on a copy. The person's own Pages are as they were.",
              ...said,
              ...(looks ? [look(on.tools, withNew(asked, trial))] : []),
            ].join("\n\n"),
            images,
          };
        });
      } catch (error) {
        if (!(error instanceof NoTrialError)) throw error;
        throw new ToolRefusal(`${copyIsGone} Leave \`goOn\` out and give all the steps again.`);
      }
    },
  });
}

/** Does the steps on a copy, until one is refused, and tells what each answered. */
async function done(
  steps: readonly Step[],
  trial: Trial,
  on: OnCopy,
): Promise<{ said: string[]; isWhole: boolean; images: AgentImage[] }> {
  const said: string[] = [];
  const images: AgentImage[] = [];
  let left = longestAnswers;
  for (const [index, { tool: name, input }] of steps.entries()) {
    const about = `Step ${trial.steps.length + 1}, ${name}`;
    const asked = withNew(input, trial);
    const answer = await step(name, asked, trial, on);
    const { text, pages = [], isError } = answer;
    if (isError) {
      const after = steps.length - index - 1;
      said.push(
        `${about}, was refused${after > 0 ? `, and ${counted(after, "step")} after it not done` : ""}:\n${text}`,
      );
      return { said, isWhole: false, images };
    }
    const made = name === "create" ? pages.map(({ id }) => id) : [];
    trial.made.push(...made);
    trial.steps.push({ tool: name, input: asked, made, isTaken: false });
    trial.settle();
    images.push(...(answer.images ?? []));
    said.push(
      `${about}:\n${text.length <= left ? text : "Done. Its answer is too long to be told beside the others: ask for it alone, with `goOn`."}`,
    );
    left -= Math.min(left, text.length);
  }
  return { said, isWhole: true, images };
}

async function step(
  name: Step["tool"],
  input: unknown,
  trial: Trial,
  on: OnCopy,
): ReturnType<typeof callTool> {
  const its = name === "press" || name === "to_day" ? onlyThere(on, trial)[name] : undefined;
  return callTool(its ?? on.all.find((each) => each.name === name)!, input);
}

/** What can be done on a copy alone. */
function onlyThere({ tools }: OnCopy, trial: Trial) {
  const { sight, databases, today } = tools;
  return {
    press: {
      name: "press",
      input: pressInput,
      readOnly: false,
      run: (asked: unknown) => {
        const { page: address, button: called } = asked as z.infer<typeof pressInput>;
        const row = sight.pageToChange(address);
        const setup = row.parentId === null ? null : databases.setup(row.parentId);
        if (!setup) throw new ToolRefusal("This Page is no row of a Database.");
        const button = propertyNamed(propertiesOf(setup), called);
        const press = databases.wouldPress({ page: row.id, propertyId: button.id });
        databases.press({ page: row.id, propertyId: button.id }, tools.by());
        return {
          text: press.is === "ready" ? "Pressed." : "Pressed. The row held all of it already.",
        };
      },
    },
    to_day: {
      name: "to_day",
      input: toDayInput,
      readOnly: false,
      run: async (asked: unknown) => {
        const { day } = asked as z.infer<typeof toDayInput>;
        const [first, last] = [addDays(today(), 1), addDays(today(), daysAhead)];
        if (day < first || day > last) {
          throw new ToolRefusal(
            `It is ${today()} on the copy, and days only go forward: ${first} to ${last}.`,
          );
        }
        const { came, said } = await trial.goTo(day);
        const seen = new Set(sight.pages().map(({ id }) => id));
        const rows = came.filter(({ id }) => seen.has(id));
        const lines = [
          ...rows.slice(0, messagesAtOnce).map((row) => `- Made by itself: ${linkToPage(row)}`),
          ...said
            .slice(0, messagesAtOnce)
            .map((each) => `- Reminded on ${each.day}: “${each.title}”`),
        ];
        const more = rows.length + said.length - lines.length;
        return {
          text: `It is the end of ${day} on the copy now. ${lines.length > 0 ? `Until then this came:\n${asContent(lines.join("\n"))}` : "Nothing came until then."}${more > 0 ? `\nAnd ${more} more.` : ""}`,
        };
      },
    },
  };
}
const pressInput = z.strictObject({ page: z.string().max(500), button: z.string().max(500) });
const toDayInput = z.strictObject({ day: aDay });

/** The same with the Pages it calls new by the addresses they have. */
const withNew = <Asked>(asked: Asked, { made }: Pick<Trial, "made">): Asked =>
  asked === undefined
    ? asked
    : (JSON.parse(
        JSON.stringify(asked).replaceAll(/\/pages\/new-(\d+)/g, (address, count: string) => {
          const id = made[Number(count) - 1];
          return id === undefined ? address : pageAddressOf(id);
        }),
      ) as Asked);

type Looking = Pick<LoomToolInput<"try_out">, "database" | "button" | "reminders" | "rows">;

const databaseNamed = ({ sight }: Tools, { database }: Looking): Page => {
  if (database === undefined) {
    throw new ToolRefusal("`button` and `reminders` need the `database` they are about.");
  }
  return sight.page(database);
};
const aboutDatabase = (tools: Tools, asked: Looking): ToolPage[] => {
  const page = databaseNamed(tools, asked);
  return [{ id: page.id, title: pageTitle(page) }];
};

/** What a press would do and which reminders come, where nothing is done. */
function look(tools: Tools, asked: Looking): string {
  const { sight, databases } = tools;
  const page = databaseNamed(tools, asked);
  const worked = databases.workedOut(page.id, { sees: sight.seeing() });
  if (!worked) throw new ToolRefusal("This Page is no Database.");
  const all = rowsIn(sight.pages(), page);
  const rows =
    asked.rows?.map((each) => {
      const row = sight.page(each);
      if (all.some(({ id }) => id === row.id)) return row;
      throw new ToolRefusal(
        `“${pageTitle(row)}” (${pageAddressOf(row.id)}) is no row of this Database.`,
      );
    }) ?? all;
  const tried = { page, worked, rows };
  return [
    ...(asked.button === undefined ? [] : [pressed(tools, tried, asked.button)]),
    ...(asked.reminders === undefined ? [] : [reminded(tools, tried, asked.reminders)]),
  ].join("\n\n");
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
  const hasOwn = ({ id }: Property) =>
    rows.some((row) => spanOf(worked.valuesOf(row.id)[id])?.remind !== undefined);
  const dates = propertiesOf(setup).filter(
    (property) =>
      (property.remind ?? []).length > 0 || (property.type === "date" && hasOwn(property)),
  );
  if (dates.length === 0) {
    return "No Property of this Database reminds of its day, and no row does by itself: change_database sets that up with `remind`, and a row's Date can end in a reminder of its own.";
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
    const day = firstDay(values[date.id]);
    if (day === null) return "they have no day there";
    if (isDone(setup, values)) return "they are done";
    if (day < today) return "their day is over";
    const [first] = momentsOf(date, values[date.id]).toSorted();
    if (first === undefined) return "their day has no time to count back from";
    return first.slice(0, 10) > until ? "it comes later" : "its time is over";
  };
  return [...Map.groupBy(rows, why)].map(([reason, all]) => {
    const more = all.length - namedWithout;
    const named = all.slice(0, namedWithout).map(linkToPage).join(", ");
    return `- None by ${date.name}, as ${reason}: ${named}${more > 0 ? ` and ${more} more` : ""}`;
  });
}
