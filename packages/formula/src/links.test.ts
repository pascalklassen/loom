// Lines that follow links, out of a Page and in to it, and lists of values.

import { describe, expect, test } from "vitest";
import { formulasOf, type DatabaseSetup } from "./index.ts";
import { databases, giving, rows, sourceOf } from "./testing/sample.ts";

const ofTask = giving("tasks");
const ofSpec = giving("specs");

test.each([
  ["[Spec].[Title]", "t1", "Alpha"],
  ["[Spec].[Due date]", "t1", "2027-01-10"],
  ["[Spec].[Due date]-[Due date]", "t1", 21],
  ['[Spec].[Area]="app"', "t1", true],
  ["[Spec].[Main Task].[Price]", "t1", 4],
  // Nothing comes of a link that isn't there.
  ["[Spec].[Title]", "empty", null],
  ["[Spec].[Main Task].[Price]", "t3", null],
  ["SUM([Waits for].[Price])", "t2", 12],
  ["SUM([Waits for].[Price])", "t1", 0],
  ["MIN([Waits for].[Due date])", "t2", "2026-12-20"],
  ["MIN([Waits for].[Due date])", "t1", null],
  // From many to many: those of each, one after the other.
  ["COUNTA([Spec].[Tasks])", "t1", 3],
  ["COUNTA([Spec].[Tasks].[Waits for])", "t1", 2],
  ["SUM([Waits for].[Spec].[Budget])", "t2", 200],
  // One that isn't limited gives its Pages and their titles.
  ["COUNTA([About])", "t4", 2],
  ['TEXTJOIN(", ",TRUE,[About].[Title])', "t4", "Alpha, T1"],
])("%s on %s gives %j", (line, page, value) => {
  expect(ofTask(line, page)).toEqual(value);
});

test.each([
  ["COUNTA([Tasks])", 3, 0],
  ["COUNTA([Tasks].[Due date])", 3, 0],
  ["COUNT([Tasks].[Price])", 3, 0],
  ["SUM([Tasks].[Price])", 16, 0],
  ["AVERAGE([Tasks].[Amount])", 3.33333333333333, "#DIV/0!"],
  ["MAX([Tasks].[Due date])", "2026-12-30", null],
  ['COUNTIF([Tasks].[Status],"Done")', 2, 0],
  ['COUNTIF([Tasks].[Status],"Done")/COUNTA([Tasks])', 0.666666666666667, "#DIV/0!"],
  ['COUNTIF([Tasks].[Tags],"urgent")', 1, 0],
  ['SUMIF([Tasks].[Status],"Done",[Tasks].[Price])', 12, 0],
  ["SUM([Tasks].[Price]*[Tasks].[Amount])", 42, 0],
  // Formulas of the Pages it reads.
  ["SUM([Tasks].[Total])", 42, 0],
  ["[Open Tasks]", ["t2"], null],
  ["SUM([Open Tasks].[Total])", 12, 0],
  ["[Main Task]", ["t2"], null],
  ["[Main Task].[Total]", 12, null],
  ['FILTER([Tasks],[Tasks].[Status]="Done")', ["t1", "t4"], null],
  ['SUM(FILTER([Tasks].[Price],[Tasks].[Status]="Done"))', 12, 0],
  ['SUM(FILTER([Tasks].[Price],([Tasks].[Status]="Done")*([Tasks].[Price]>5)))', 10, 0],
  ["SUM(FILTER([Tasks].[Price],MONTH([Tasks].[Due date])=12))", 16, 0],
  ["SUM(FILTER([Tasks].[Price],NOT([Tasks].[Paid])))", 6, 0],
  ['TEXTJOIN(", ",TRUE,FILTER([Tasks].[Title],[Tasks].[Price]>99,"none"))', "none", "none"],
  // The same condition over the same Pages leaves pairs that fit.
  [
    "SUM(FILTER([Tasks].[Price],[Tasks].[Amount]>2)*FILTER([Tasks].[Amount],[Tasks].[Amount]>2))",
    22,
    0,
  ],
  ["ISBLANK([Tasks])", false, true],
  ["AND([Tasks].[Price]>1)", true, false],
  ["OR([Tasks].[Price]>5)", true, false],
  ['TEXTJOIN(", ",TRUE,[Tasks].[Title]&" ("&[Tasks].[Price]&")")', "T1 (10), T2 (4), T4 (2)", null],
  ["COUNTIF([Tasks],[Main Task])", 1, 0],
  ["COUNTIF([Tasks].[Spec],[Main Task].[Spec])", 3, 0],
  // The same Page counts each time, and is shown once.
  ["COUNTA([Tasks].[Spec])", 3, 0],
  ["[Tasks].[Spec]", ["alpha"], null],
])("%s of a Spec with Tasks gives %j, of one without %j", (line, value, without) => {
  expect(ofSpec(line)).toEqual(value);
  expect(ofSpec(line, "gamma")).toEqual(without);
});

// What COUNTIF and SUMIF can look for.
describe("over the prices 10, 4, 7, 2, 3 and one that is empty", () => {
  const tasks = ["t1", "t2", "t3", "t4", "t5", "empty"];
  const given = giving("tasks", sourceOf({ ...rows, all: { waits: tasks } }));
  test.each([
    ['COUNTIF([Waits for].[Price],">3")', 3],
    ['COUNTIF([Waits for].[Price],">=3")', 4],
    ['COUNTIF([Waits for].[Price],"<3")', 1],
    ['COUNTIF([Waits for].[Price],"<=3")', 2],
    ['COUNTIF([Waits for].[Price],"=3")', 1],
    ['COUNTIF([Waits for].[Price],"3")', 1],
    ["COUNTIF([Waits for].[Price],3)", 1],
    ['COUNTIF([Waits for].[Price],"<>3")', 5],
    ['COUNTIF([Waits for].[Price],"<>")', 5],
    ['COUNTIF([Waits for].[Price],"")', 1],
    ['COUNTIF([Waits for].[Price],">"&1+2)', 3],
    ['COUNTIF([Waits for].[Due date],"<"&DATE(2026,12,29))', 3],
    ['COUNTIF([Waits for].[Due date],"<2026-12-29")', 3],
    ["COUNTIF([Waits for].[Due date],TODAY())", 1],
    ["COUNTIF([Waits for].[Paid],TRUE)", 1],
    ['COUNTIF([Waits for].[Paid],"FALSE")', 5],
    ['COUNTIF([Waits for].[Title],"t*")', 5],
    ['COUNTIF([Waits for].[Title],"<>t*")', 1],
    ['COUNTIF([Waits for].[Title],"?1")', 1],
    ['COUNTIF([Waits for].[Title],"T~*")', 0],
    ['COUNTIF([Waits for].[Title],">T3")', 2],
    ['COUNTIF([Waits for].[Status],"<>Done")', 3],
    ['COUNTIF([Waits for].[Status],"D*")', 3],
    ['COUNTIF([Waits for].[Status],"")', 1],
    ['SUMIF([Waits for].[Price],">3")', 21],
    ['SUMIF([Waits for].[Title],"T1",[Waits for].[Amount])', 2],
    // A list that isn't there has nothing in it, not one empty value.
    ['SUMIF(IF([Paid],[Waits for].[Note]),"",[Waits for].[Price])', 0],
    ['COUNTIF(IF([Paid],[Waits for].[Note]),"")', 0],
    ['COUNTIF([Waits for].[Title],"T~1")', 0],
  ])("%s gives %j", (line, value) => expect(given(line, "all")).toEqual(value));

  test("a name that is worked out is meant as it is, signs and all", () => {
    const signs = giving(
      "tasks",
      sourceOf({
        a: { title: "Why?" },
        b: { title: "Whys" },
        all: { note: "Why?", waits: ["a", "b"] },
      }),
    );
    expect(signs('COUNTIF([Waits for].[Title],"Why?")', "all")).toBe(2);
    expect(signs("COUNTIF([Waits for].[Title],[Note])", "all")).toBe(1);
  });
});

test("a value of one Page that can't be worked out", () => {
  const given = giving(
    "tasks",
    sourceOf({
      a: { price: 1, amount: 0 },
      b: { price: 6, amount: 2 },
      all: { waits: ["a", "b"] },
    }),
  );
  const each = "[Waits for].[Price]/[Waits for].[Amount]";
  expect(given(`SUM(${each})`, "all")).toBe("#DIV/0!");
  expect(given(`SUM(IFERROR(${each},0))`, "all")).toBe(3);
  expect(given(`COUNT(${each})`, "all")).toBe(1);
  expect(given(`COUNTA(${each})`, "all")).toBe(2);
  expect(given(`COUNTIF(${each},3)`, "all")).toBe(1);
});

// A row that comes back from the Trash keeps its links, though its Property takes only one by now.
describe("a Property for one Page that holds two", () => {
  const source = sourceOf({
    one: { title: "One", spec: ["a", "b"], price: 1 },
    two: { title: "Two", spec: ["a"], price: 2 },
    a: { title: "A", budget: 5, main: ["one"] },
    b: { title: "B", budget: 7 },
    all: { waits: ["one", "two", "none"], spec: ["b"] },
    both: { waits: ["one", "two"], spec: ["a", "b"] },
    none: {},
  });
  const setup = databases.map((database) => ({
    ...database,
    properties: [
      ...database.properties,
      ...(database.id === "tasks"
        ? [
            { id: "its", name: "Its Spec", type: "formula" as const, formula: "{property:spec}" },
            {
              id: "cost",
              name: "Cost",
              type: "formula" as const,
              formula: "{property:spec}.{property:budget}",
            },
          ]
        : []),
    ],
  }));
  const given = giving("tasks", source, setup);
  const failure = {
    error: "#VALUE!",
    why: "Spec holds 2 Pages, though it is set to one.",
  };

  test.each([
    "[Spec].[Budget]",
    "[Spec].[Title]",
    "[Spec].[Main Task]",
    "[Spec].[Main Task].[Price]",
    "[Spec].[Tasks]",
    "[Its Spec].[Budget]",
    "[Cost]",
    '[Spec].[Title]&"!"',
    "[Spec]=[Its Spec]",
    "IF([Spec]=[Its Spec],[Spec])",
    "SUM([Spec].[Budget])",
    // These pass over what can't be worked out, and would leave the two out.
    "COUNT([Spec].[Budget])",
    "COUNTA([Spec].[Budget])",
    "COUNTA([Spec].[Main Task])",
    "COUNTA([Cost])",
    'COUNTIF([Spec].[Budget],">1")',
    'SUMIF([Spec].[Budget],">1")',
    "ISBLANK([Spec].[Budget])",
  ])("%s says so", (line) => expect(given.whole(line, "one")).toEqual(failure));

  test.each([
    "SUM([Waits for].[Spec].[Budget])",
    "COUNTA([Waits for].[Spec].[Budget])",
    "COUNTA([Waits for].[Spec].[Main Task])",
    "COUNT([Waits for].[Cost])",
    'COUNTIF([Waits for].[Spec].[Budget],">1")',
    'SUMIF([Waits for].[Spec].[Budget],">1")',
    // Whether its price counts depends on which of the two is meant.
    "SUMIF([Waits for].[Spec],[Spec],[Waits for].[Price])",
    "ISBLANK([Waits for].[Spec].[Budget])",
    'TEXTJOIN(",",TRUE,[Waits for].[Spec].[Title])',
  ])("%s says so of one row among others", (line) =>
    expect(given.whole(line, "all")).toEqual(failure),
  );

  test.each([
    ["COUNTA([Spec])", "one", 2],
    ["COUNTA([Its Spec])", "one", 2],
    ["COUNTA([Spec],[Price])", "one", 3],
    ["ISBLANK([Spec])", "one", false],
    ["[Spec]", "one", ["a", "b"]],
    ["[Its Spec]", "one", ["a", "b"]],
    ["IF([Price]=1,[Spec])", "one", ["a", "b"]],
    ["IFERROR([Spec],[Its Spec])", "one", ["a", "b"]],
    // Whoever writes this says what to have in place of any error.
    ["IFERROR([Spec].[Budget],0)", "one", 0],
    ["COUNTA([Waits for].[Spec])", "all", 3],
    ["COUNTIF([Waits for].[Spec],[Spec])", "all", 1],
    ["[Waits for].[Spec]", "all", ["a", "b"]],
    // Its row keeps its place among the others.
    ["FILTER([Waits for].[Spec],[Waits for].[Price]=2)", "all", ["a"]],
    ["COUNTA(FILTER([Waits for].[Spec],[Waits for].[Price]=1))", "all", 2],
    // With one Page all is as before.
    ["COUNTA([Spec])", "two", 1],
    ["[Spec].[Budget]", "two", 5],
    ["COUNTA([Spec])", "none", 0],
  ])("%s on %s gives %j", (line, page, value) => expect(given(line, page)).toEqual(value));

  test("nor is it known which one to look for", () => {
    expect(given.whole("COUNTIF([Waits for].[Spec],[Spec])", "both")).toEqual(failure);
  });
});

// A Page has several Tags, and is picked by whether one of them is the wanted one.
describe("FILTER by a tag", () => {
  const given = giving(
    "specs",
    sourceOf({
      a: {
        title: "A",
        spec: ["s"],
        tags: ["home", "work"],
        price: 1,
        status: "done",
        note: "Work",
      },
      b: { title: "B", spec: ["s"], price: 2, status: "open" },
      c: { title: "C", spec: ["s"], tags: ["urgent", "home"], price: 4, status: "open" },
      d: { title: "D", spec: ["s"], tags: ["work"], price: 8, status: "done" },
      s: { title: "Home", main: ["a"] },
    }),
  );
  test.each([
    ['FILTER([Tasks],[Tasks].[Tags]="home")', ["a", "c"]],
    ['FILTER([Tasks],"home"=[Tasks].[Tags])', ["a", "c"]],
    ['FILTER([Tasks],[Tasks].[Tags]<>"home")', ["b", "d"]],
    ['FILTER([Tasks],NOT([Tasks].[Tags]="home"))', ["b", "d"]],
    ['FILTER([Tasks],[Tasks].[Tags]="")', ["b"]],
    ['FILTER([Tasks],[Tasks].[Tags]<>"")', ["a", "c", "d"]],
    ["FILTER([Tasks],[Tasks].[Tags]=[Title])", ["a", "c"]],
    ['SUM(FILTER([Tasks].[Price],[Tasks].[Tags]="work"))', 9],
    // With other conditions, in any order.
    ['FILTER([Tasks],([Tasks].[Tags]="home")*([Tasks].[Status]="Done"))', ["a"]],
    ['FILTER([Tasks],([Tasks].[Status]="Open")*([Tasks].[Tags]="home"))', ["c"]],
    ['FILTER([Tasks],([Tasks].[Tags]="home")*([Tasks].[Tags]="work"))', ["a"]],
    ['FILTER([Tasks],([Tasks].[Tags]="urgent")+([Tasks].[Tags]="work"))', ["a", "c", "d"]],
    ['FILTER([Tasks],([Tasks].[Tags]="home")*2>1)', ["a", "c"]],
    ['FILTER([Tasks],[Tasks].[Tags]="urgent",[Main Task])', ["c"]],
    ['COUNTA(FILTER([Tasks],[Tasks].[Spec].[Main Task].[Tags]="work"))', 4],
    // Of the Tags themselves it picks Tags, as before.
    ['TEXTJOIN(",",TRUE,FILTER([Tasks].[Tags],[Tasks].[Tags]<>"home"))', "work, urgent, work"],
    ['COUNTIF([Tasks].[Tags]="home",TRUE)', 2],
    ['AND([Tasks].[Tags]="home")', false],
  ])("%s gives %j", (line, value) => {
    expect(given(line, "s")).toEqual(
      typeof value === "string" ? value.replaceAll(", ", ",") : value,
    );
  });
});

test("two ways in have two names", () => {
  const two: DatabaseSetup[] = databases.map((database) =>
    database.id === "tasks"
      ? {
          ...database,
          properties: [
            ...database.properties,
            { id: "epic", name: "Epic", type: "pages", linksTo: "specs" },
          ],
        }
      : database,
  );
  const given = giving("specs", sourceOf({ ...rows, t5: { ...rows["t5"], epic: ["alpha"] } }), two);
  expect(given("COUNTA([Tasks, Spec])")).toBe(3);
  expect(given("COUNTA([Tasks, Epic])")).toBe(1);
  const { problem } = formulasOf(two).read("COUNTA([Tasks])", { database: "specs" });
  expect(problem?.message).toBe(
    "Tasks link here in more than one way. Write [Tasks, Spec] or [Tasks, Epic].",
  );
});

test("what the caller throws comes out as it is", () => {
  const source = sourceOf(rows);
  class Hidden extends Error {}
  const given = giving("specs", {
    ...source,
    value: (page, property) => {
      if (page === "t4") throw new Hidden();
      return source.value(page, property);
    },
  });
  for (const line of [
    "SUM([Tasks].[Price])",
    "IFERROR(SUM([Tasks].[Price]),0)",
    "ISBLANK([Tasks].[Price])",
    "COUNT([Tasks].[Total])",
    "SUM(IFERROR([Tasks].[Total],0))",
  ]) {
    expect(() => given(line)).toThrow(Hidden);
    // And again, now that something may be remembered.
    expect(() => given(line)).toThrow(Hidden);
  }
  expect(given("SUM([Tasks].[Price])", "beta")).toBe(10);
});
