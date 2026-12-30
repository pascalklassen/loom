// What can stand at the caret, here a |, and what taking one makes of the line.

import { describe, expect, test } from "vitest";
import { formulasOf, functions, type DatabaseSetup, type PropertySetup } from "./index.ts";
import { databases } from "./testing/sample.ts";

const formulas = formulasOf(databases);
function at(drawn: string, database = "tasks", property?: string) {
  const caret = drawn.indexOf("|");
  const line = drawn.replace("|", "");
  return { line, ...formulas.suggest(line, caret, { database, property }) };
}
const names = (drawn: string, database?: string, property?: string) =>
  at(drawn, database, property).items.map(({ name }) => name);
/** The line, with its caret, once the one of that name is taken. */
function taken(drawn: string, name: string, database?: string) {
  const { line, items } = at(drawn, database);
  const item = items.find((each) => each.name === name);
  if (!item) throw new Error(`${drawn} doesn't suggest ${name}`);
  const { from, to, text, caret } = item;
  const after = line.slice(0, from) + text + line.slice(to);
  return `${after.slice(0, from + caret)}|${after.slice(from + caret)}`;
}

const ofTasks = [
  "Title",
  "Price",
  "Amount",
  "Note",
  "Due date",
  "Begin",
  "Paid",
  "Site",
  "Status",
  "Size",
  "Tags",
  "Spec",
  "Waits for",
  "About",
  "Total",
  "Tasks",
  "Specs",
];

test.each(["|", "=|", "[Price]*|", "SUM(|", "IF([Price]>2,|", "1+(|", "[Price] * |"])(
  "%s: every name and function",
  (line) => {
    const all = names(line);
    expect(all.slice(0, ofTasks.length)).toEqual(ofTasks);
    expect(all).toContain("SUM");
    expect(all).toHaveLength(ofTasks.length + functions.length);
  },
);

test.each(["[Price]|", "[Price] |", "2|", "SUM(1)|", "[Price]%|", '"a"|', "TRUE |"])(
  "%s: nothing, since a sign has to come first",
  (line) => expect(names(line)).toEqual([]),
);

test.each([
  ["[|", ofTasks],
  ["[pr|", ["Price"]],
  [
    "[Price]*[a|",
    ["Amount", "About", "Due date", "Paid", "Status", "Tags", "Waits for", "Total", "Tasks"],
  ],
  ["su|", ["SUM", "SUMIF", "SUBSTITUTE"]],
  ["AVERAGE(am|", ["Amount"]],
  // What the link leads to, and only that.
  ["[Spec].[|", ["Title", "Area", "Due date", "Budget", "Main Task", "Open Tasks", "Tasks"]],
  ["[Spec].|", ["Title", "Area", "Due date", "Budget", "Main Task", "Open Tasks", "Tasks"]],
  ["SUM([Spec].[Main Task].[am|", ["Amount"]],
  // Without its bracket too, and then it is no function.
  ["[Spec].a|", ["Area", "Due date", "Main Task", "Open Tasks", "Tasks"]],
  ["SUM([Spec].[Main Task].am|", ["Amount"]],
  ["[About].[|", ["Title"]],
  ["[Price].[|", []],
  ["[Nobody].[|", []],
])("%s: %j", (line, wanted) => {
  expect(names(line)).toEqual(wanted);
});

test.each([
  ['[Status]="|', ["Open", "Doing", "Done"]],
  ['[Status]<>"d|', ["Doing", "Done"]],
  ['IF([Price]>2,[Status]="d|"', ["Doing", "Done"]],
  ['[Spec].[Area]="|', ["App", "Server"]],
  ['COUNTIF([Tags],"|', ["urgent", "home", "work"]],
  ['SUMIF([Waits for].[Status],"do|"', ["Doing", "Done"]],
  ['COUNTIF(FILTER([Waits for].[Status],[Waits for].[Price]>2),"do|")', ["Doing", "Done"]],
  ['SWITCH([Status],"d|"', ["Doing", "Done"]],
  ['SWITCH([Status],"Open",1,"d|"', ["Doing", "Done"]],
  // No values there.
  ['SWITCH([Status],"Open","d|"', []],
  ['[Note]="|', []],
  ['COUNTIF([Tags],"a"&"|', []],
  ['IF([Paid],"|', []],
  ['"|', []],
])("%s: the values %j", (line, wanted) => {
  expect(names(line)).toEqual(wanted);
});

test("without a quote yet the values come first", () => {
  expect(names("[Status]=|").slice(0, 4)).toEqual(["Open", "Doing", "Done", "Title"]);
  expect(names("COUNTIF([Tags],|").slice(0, 4)).toEqual(["urgent", "home", "work", "Title"]);
});

test("none that would read itself, or doesn't work", () => {
  expect(names("|", "tasks", "total")).not.toContain("Total");
  const broken = databases.map((each) => ({
    ...each,
    properties: each.properties.map((one) => ({ ...one, deleted: one.id === "price" })),
  }));
  const { items } = formulasOf(broken).suggest("[", 1, { database: "tasks" });
  expect(items.map(({ name }) => name)).not.toContain("Total");
  expect(items.map(({ name }) => name)).not.toContain("Price");
});

test.each([
  ["[Price]*|", "Amount", "[Price]*[Amount]|"],
  ["[Price]*[am|", "Amount", "[Price]*[Amount]|"],
  ["[Pr|ize]*2", "Price", "[Price]|*2"],
  ["[|]*2", "Price", "[Price]|*2"],
  ["[Pr| *[Amount]", "Price", "[Price]| *[Amount]"],
  ["1+su|", "SUM", "1+SUM(|)"],
  ["1+su|([Price])", "SUM", "1+SUM(|[Price])"],
  ["to|", "TODAY", "TODAY()|"],
  ['[Status]="do|', "Done", '[Status]="Done"|'],
  ['IF([Status]="do|",1,2)', "Done", 'IF([Status]="Done"|,1,2)'],
  ["[Status]=|", "Done", '[Status]="Done"|'],
])("%s and %s make %s", (line, name, after) => {
  expect(taken(line, name)).toBe(after);
});

test("a name with signs in it is put in as it has to be written", () => {
  expect(taken("[cost|", "Cost [EUR]", "odd")).toBe("[Cost '[EUR']]|");
  // All of the one that is there goes, whatever is in it.
  expect(taken("[Cost| '[EUR']]*2", "Cost [EUR]", "odd")).toBe("[Cost '[EUR']]|*2");
  expect(taken("[Cost '[EU|R']]*2", "Cost [EUR]", "odd")).toBe("[Cost '[EUR']]|*2");
  expect(taken('[Say| "hi"]&""', 'Say "hi"', "odd")).toBe('[Say "hi"]|&""');
  expect(taken('[Kind]="the| ""best"""', 'the "best"', "odd")).toBe('[Kind]="the ""best"""|');
  expect(taken('COUNTIF([Kind],"th|e ""best""")', 'the "best"', "odd")).toBe(
    'COUNTIF([Kind],"the ""best"""|)',
  );
  expect(taken('[Kind]="the|', 'the "best"', "odd")).toBe('[Kind]="the ""best"""|');
});

test("each says what it is", () => {
  const about = Object.fromEntries(
    at("|", "specs").items.map(({ name, is, about: words }) => [name, [is, words]]),
  );
  expect(about).toMatchObject({
    Title: ["name", "Text"],
    "Due date": ["name", "Date"],
    "Main Task": ["name", "Pages"],
    "Open Tasks": ["name", "Formula"],
    Tasks: ["name", "Pages, linked by Spec"],
    SUM: ["function", "Adds up numbers. Empty ones are skipped."],
  });
  expect(at("[Area]=|", "specs").items[0]).toMatchObject({
    name: "App",
    is: "value",
    about: "a value of Area",
  });
});

describe("the function around the caret", () => {
  test.each([
    ["SUM(|", { name: "SUM", argument: 0 }],
    ["IF([Price]>2,|", { name: "IF", argument: 1 }],
    ["IF(SUM(1,2)>2,1,|3)", { name: "IF", argument: 2 }],
    ["IF((1,|", undefined],
    ['IF("(,,",|', { name: "IF", argument: 1 }],
    ["IF(SUM([Pri|", { name: "SUM", argument: 0 }],
    ["SUM(1)|", undefined],
    ["nobody(|", undefined],
    ["|", undefined],
  ])("%s", (line, call) => {
    const { call: found } = at(line);
    expect(found && { name: found.of.name, argument: found.argument }).toEqual(call);
  });

  test("which of several that come again it is at", () => {
    // SUM has one argument that repeats, IFS a pair.
    expect(at("SUM(1,2,|").call?.argument).toBe(0);
    expect(at("IFS(TRUE,1,|").call?.argument).toBe(0);
    expect(at("IFS(TRUE,1,TRUE,|").call?.argument).toBe(1);
    expect(at("SWITCH(1,2,3,|").call?.argument).toBe(1);
    expect(at("SWITCH(1,2,3,4,|").call?.argument).toBe(2);
    expect(at("TEXTJOIN(1,2,3,4,|").call?.argument).toBe(2);
    expect(at("ROUND(1,2,|").call?.argument).toBe(1);
  });
});

test("the functions are the ones decided on", () => {
  const groups = Map.groupBy(functions, ({ group }) => group);
  const listed = [...groups].map(
    ([group, all]) => `${group}: ${all.map(({ name }) => name).join(" ")}`,
  );
  // https://github.com/pascalklassen/loom/issues/29, "The first functions", and what came since.
  expect(listed).toEqual([
    "Numbers: SUM AVERAGE MIN MAX ROUND ROUNDUP ROUNDDOWN ABS MOD",
    "Lists: ALL COUNT COUNTA COUNTIF SUMIF FILTER",
    "Logic: IF IFS SWITCH AND OR NOT ISBLANK IFERROR",
    "Dates: TODAY DATE YEAR MONTH DAY DAYS EDATE EOMONTH WEEKDAY ISOWEEKNUM",
    "Text: LEN LEFT RIGHT SUBSTITUTE TEXT TEXTJOIN",
  ]);
});

const property = (name: string, more: Partial<PropertySetup>): PropertySetup => ({
  id: name,
  name,
  type: "number",
  ...more,
});

test("each function's example is a line that works", () => {
  const setup: DatabaseSetup[] = ["Specs", "Tasks"].map((name) => ({
    id: name,
    name,
    properties: [
      ...["Price", "Amount", "Budget", "Hours"].map((each) =>
        property(`${name} ${each}`, { name: each }),
      ),
      ...["Due date", "Begin"].map((each) =>
        property(`${name} ${each}`, { name: each, type: "date" }),
      ),
      property(`${name} Paid`, { name: "Paid", type: "checkbox" }),
      property(`${name} Status`, {
        name: "Status",
        type: "status",
        values: [{ id: "done", name: "Done" }],
      }),
      ...(name === "Tasks"
        ? [property("spec", { name: "Spec", type: "pages", linksTo: "Specs" })]
        : []),
    ],
  }));
  const all = formulasOf(setup);
  for (const { example } of functions) {
    expect(all.read(example, { database: "Specs" })).toMatchObject({ line: example, formula: {} });
  }
});
