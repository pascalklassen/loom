import { loomToolInputs, type LoomToolName } from "@loom/contract";
import { firstLanguage, speak, type Language } from "@loom/language";
import { afterEach, describe, expect, test } from "vitest";
import type { AskedLine } from "./asked-line.ts";
import { askedOf } from "./loom-call.ts";

afterEach(() => speak(firstLanguage));

const tools = Object.keys(loomToolInputs) as LoomToolName[];
const idOf = (last: string) => `9a000000-0000-4000-8000-00000000000${last}`;
const jobs = `/pages/${idOf("1")}`;

const said = (tool: LoomToolName, input: Record<string, unknown>): AskedLine[] =>
  askedOf(tool, input, { titleOf: (address) => `Page ${address}`, today: "2027-01-17" }).flat();
const setup = (asked: Record<string, unknown>) =>
  said("change_database", { database: jobs, ...asked }).slice(1);

// -- inputs made from the schema

/** What is read of a schema of zod's: its kind, and what is in it. */
interface Schema {
  description?: string;
  safeParse: (value: unknown) => { success: boolean };
  def: {
    type: string;
    shape?: Record<string, Schema>;
    innerType?: Schema;
    element?: Schema;
    valueType?: Schema;
    options?: Schema[];
    entries?: Record<string, string>;
    values?: unknown[];
    in?: Schema;
  };
}

const texts = ["Oak", "Ash", "2027-02-01", "2027-03-05", "18:00", "09:00", "#3d7ea6", "#b3541e"];
const numbers = [3, 40, 1, 2, 0.5];

/**
 * Values that a schema takes, each asking for something else: for every field and every
 * value that one of a few can be, one that differs in that alone.
 */
function samples(schema: Schema): unknown[] {
  const { type, ...of } = schema.def;
  const two = (values: unknown[]) =>
    values.filter((value) => schema.safeParse(value).success).slice(0, 2);
  switch (type) {
    case "string":
      return two(
        schema.description?.includes("by its address, such as /pages/")
          ? [jobs, `/pages/${idOf("2")}`]
          : texts,
      );
    case "number":
      return two(numbers);
    case "boolean":
      return [true, false];
    case "unknown":
      return ["Oak", "Ash"];
    case "enum":
      return Object.values(of.entries!);
    case "literal":
      return of.values!;
    case "nullable":
      return [...samples(of.innerType!), null];
    case "optional":
      return samples(of.innerType!);
    case "pipe":
      return samples(of.in!);
    case "union":
      return of.options!.flatMap(samples);
    case "record":
      return samples(of.valueType!).map((value) => ({ Size: value }));
    case "array": {
      const each = samples(of.element!);
      const lists = [[], ...each.map((value) => [value]), each.slice(0, 2)];
      return lists.filter((list) => schema.safeParse(list).success);
    }
    case "object": {
      const fields = Object.entries(of.shape!).map(
        ([name, field]) => [name, field, samples(field)] as const,
      );
      const least = Object.fromEntries(
        fields.flatMap(([name, field, [first]]) =>
          field.safeParse(undefined).success ? [] : [[name, first]],
        ),
      );
      return [
        least,
        ...fields.flatMap(([name, , values]) =>
          values.map((value) => ({ ...least, [name]: value })),
        ),
      ];
    }
    default:
      throw new Error(`No samples for a schema of the kind “${type}”`);
  }
}

const inputsOf = (tool: LoomToolName) => [
  ...new Set(
    samples(loomToolInputs[tool] as unknown as Schema)
      .filter((input) => loomToolInputs[tool].safeParse(input).success)
      .map((input) => JSON.stringify(input)),
  ),
];

/** What changes nothing where it is empty. */
const nothingIfEmpty = new Set(
  "add change views repeats choices statuses todo doing done passages chart gallery timeline takes".split(
    " ",
  ),
);
/** What has to have more than the name of what it is about to change something. */
const onlyNamed: Record<string, string> = { change: "property", views: "view", choices: "choice" };
/** What is the same as leaving it out. */
const asWithoutIt: Record<string, unknown> = { wide: false, down: false, unit: "month" };
const ofANewOne: Record<string, unknown> = { single: false, hidden: false };
/** Values, for which an empty list is as good as null. */
const holdsAValue = new Set(["is", "not", "to", "Size"]);

/** The same thing asked for in the shortest way: two that differ in this have to read differently. */
function inShort(asked: unknown, field = ""): unknown {
  if (Array.isArray(asked)) {
    const [only, ...more] = asked as Record<string, unknown>[];
    if (only === undefined) return holdsAValue.has(field) ? null : [];
    if (more.length === 0) {
      if (typeof only === "string") return only;
      // A group that is all there is, and a group of one.
      if (field === "filters" && only.match === "all") return inShort(only.filters, field);
      if (field === "filters" && Array.isArray(only.filters) && only.filters.length === 1) {
        return inShort(only.filters, field);
      }
    }
    const name = onlyNamed[field];
    return asked
      .map((one) => inShort(one, field))
      .filter((one) => !name || Object.keys(one as object).some((key) => key !== name));
  }
  if (typeof asked !== "object" || asked === null) return asked;
  const isNew = "name" in asked && "type" in asked;
  const isNewChoice = field === "choices" && !("choice" in asked);
  const same: Record<string, unknown> = {
    ...asWithoutIt,
    ...(isNew ? ofANewOne : {}),
    ...(isNewChoice ? { colour: null } : {}),
  };
  return Object.fromEntries(
    Object.entries(asked)
      .map(([key, value]) => [key, inShort(value, key)] as const)
      .filter(
        ([key, value]) =>
          !(key in same && same[key] === value) &&
          !(nothingIfEmpty.has(key) && Object.keys(value as object).length === 0),
      )
      // Both show as much time at once, each where it is the layout.
      .map(([key, value]) => [key === "calendar" ? "timeline" : key, value]),
  );
}

describe.each<Language>(["en-US", "de-DE"])("in %s", (language) => {
  test.each(tools)("whatever %s is asked to do is said", (tool) => {
    speak(language);
    const by = new Map<string, Map<string, string>>();
    for (const input of inputsOf(tool)) {
      const words = JSON.stringify(said(tool, JSON.parse(input)));
      const alike = by.get(words) ?? new Map<string, string>();
      by.set(words, alike.set(JSON.stringify(inShort(JSON.parse(input))), input));
    }
    const readAlike = [...by.values()].filter(({ size }) => size > 1);
    expect(readAlike.map((alike) => [...alike.values()])).toEqual([]);
  });
});

test("every field has words of its own", () => {
  const unsaid = tools.flatMap((tool) =>
    inputsOf(tool)
      .flatMap((input) => said(tool, JSON.parse(input)))
      .flatMap((line) => (typeof line !== "string" && line.is === "unsaid" ? line.field : [])),
  );
  // What a step takes isn't in the schema, and weekdays are for a repeat by weeks.
  expect([...new Set(unsaid)]).toEqual(["weekdays", "Size"]);
});

test("what this Loom doesn't know stands as it was given", () => {
  expect(
    setup({ dueDate: "Due", shines: "a lot", add: [{ name: "A", type: "text", x: [1] }] }),
  ).toEqual([
    "Add A (Text)",
    "Due is the due date",
    { is: "unsaid", field: "add.0.x", value: "[1]" },
    { is: "unsaid", field: "shines", value: "a lot" },
  ]);
});

test("a call that doesn't fit is said as it was given", () => {
  expect(said("change_database", { database: jobs, dueDate: 3 })).toEqual([
    expect.objectContaining({ is: "subject" }),
    { is: "unsaid", field: "database", value: jobs },
    { is: "unsaid", field: "dueDate", value: "3" },
  ]);
});

test("how a Database's rows follow each other", () => {
  expect(setup({ waits: { by: "Waits for", starts: "On" }, quickNote: ["Who", "Due"] })).toEqual([
    "Rows wait for those they link to by Waits for",
    "Rows that wait move along by On",
    "Quick note asks for the title, Who and Due",
  ]);
  expect(setup({ waits: { by: "Waits for" } })).toContain("Rows that wait stay where they are");
  expect(
    setup({
      repeats: [
        {
          template: jobs,
          unit: "week",
          weekdays: ["monday", "friday"],
          from: "2027-02-01",
          each: { by: "Contract", ends: "End", takes: [{ property: "Cost", from: "Price" }] },
          ahead: 7,
        },
        { template: jobs, stop: true },
      ],
    }),
  ).toEqual([
    `“Page ${jobs}” makes rows by itself: every week on Monday and Friday, for each Contract, until its End, a week ahead, from 1 Feb 2027`,
    `“Page ${jobs}”: Cost takes over Price`,
    `“Page ${jobs}” makes no rows by itself anymore`,
  ]);
});

test("what a Property does by itself", () => {
  const sets = [
    { property: "Finished", to: "today" },
    { property: "Again", to: "today + 7" },
    { property: "Times", to: { add: 1 } },
    { property: "Who", to: null },
  ];
  expect(
    setup({
      change: [
        { property: "State", rules: [{ becomes: "Done", sets }] },
        { property: "Press", sets },
        { property: "Cost", formula: "[Hours] * 80" },
        { property: "Due", remind: [{ before: 1, at: "18:00" }] },
        { property: "Updated", setToToday: { newRows: true, whenChanged: ["State", "Cost"] } },
        { property: "Shop", filledByClaude: "The shop, by its name" },
      ],
    }),
  ).toEqual([
    "State: when it becomes Done, sets Finished to today, Again to 7 days from then, Times to 1 more and Who to nothing",
    "Press: one press sets Finished to the day it is pressed, Again to 7 days after it is pressed, Times to 1 more and Who to nothing",
    "Cost: worked out as [Hours] * 80",
    "Due: reminds the day before at 18:00",
    "Updated: set to today in each new row and when State or Cost changes",
    "Shop: Claude fills it in: “The shop, by its name”",
  ]);
});

test("conditions of a View that is there keep its match, which the call doesn't say", () => {
  const filters = [
    { property: "Hours", test: "less-than", number: 0.0004 },
    { property: "Hours", test: "empty" },
  ];
  expect(setup({ views: [{ view: "Open", filters }] })).toEqual([
    "“Open”: rows by these conditions, all or any of them as before: Hours is less than 0.0004; Hours is empty",
  ]);
  expect(setup({ views: [{ view: "Open", match: "any", filters }] })).toEqual([
    "“Open”: rows where Hours is less than 0.0004 or Hours is empty",
  ]);
});

const title = (words: string, where: string[] = []) =>
  expect.objectContaining({ is: "title", title: words, where });

test("a step on a copy is said as the tool is that it takes", () => {
  const steps = [
    { tool: "create", input: { pages: [{ title: "Test", in: jobs }] } },
    { tool: "press", input: { page: "/pages/new-1", button: "Paid" } },
    { tool: "to_day", input: { day: "2027-02-01" } },
    { tool: "delete", input: { pages: ["/pages/new-1"] } },
    { tool: "find", input: { words: "quay", in: jobs } },
  ];
  expect(said("try_out", { steps }).slice(1)).toEqual([
    { is: "title", title: "1. Make" },
    title("Test", [`in Page ${jobs}`]),
    title("2. Press “Paid”", ["in new Page 1 of the copy"]),
    { is: "title", title: "3. Let the days go by until 1 Feb 2027" },
    { is: "title", title: "4. Delete" },
    title("new Page 1 of the copy"),
    title("5. Look for “quay”", [`in Page ${jobs}`]),
  ]);
});

test("a place that is no Page's address is said as well", () => {
  const none = { titleOf: () => null, today: undefined };
  expect(askedOf("find", { in: "project", after: 20 }, none)).toEqual([
    ["In the Project", "Without the first 20"],
  ]);
  expect(askedOf("find", { in: "Jobs" }, none)).toEqual([["In Jobs"]]);
  expect(askedOf("read", { page: "Jobs" }, none)).toEqual([
    [expect.objectContaining({ is: "subject" }), "Jobs"],
  ]);
});
