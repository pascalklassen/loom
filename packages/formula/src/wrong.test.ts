// What a line that doesn't work says, and which letters it underlines: here the
// ones between « and ».

import { describe, expect, test } from "vitest";
import {
  formulasOf,
  namedIn,
  valuesNamedIn,
  type DatabaseSetup,
  type PropertySetup,
} from "./index.ts";
import { databases } from "./testing/sample.ts";

function said(line: string, database = "tasks", setup = databases) {
  const { problem } = formulasOf(setup).read(line, { database });
  if (!problem) return "It works.";
  const { from, to, message } = problem;
  return `${line.slice(0, from)}«${line.slice(from, to)}»${line.slice(to)} ${message}`;
}

test.each([
  ["", "«» Nothing is written yet."],
  ["  = ", "«»  =  Nothing is written yet."],
  ["[Price]*", "[Price]«*» Something is missing at the end."],
  ["1+ ", "1«+»  Something is missing at the end."],
  [" SUM( \n", " SUM«(» \n Something is missing at the end."],
  ["[Price]<> ", "[Price]«<>»  Something is missing at the end."],
  ["[Price]**2", "[Price]*«*»2 Something is missing before “*”."],
  ["[Price", "«[Price» This name has no ] at its end."],
  ["[Price*[Amount]", "«[Price*»[Amount] This name has no ] at its end."],
  ['"Done', '«"Done» This text has no " at its end.'],
  ["(1+2", "«(»1+2 This ( has no )."],
  ["1+2)", "1+2«)» “)” doesn't fit here. It has no ( before it."],
  ["SUM([Price]", "«SUM»([Price] SUM has no ) at its end."],
  ["SUM", "«SUM» After SUM comes a (."],
  ["SUM(1,)", "SUM(1«,») Something is missing after this comma."],
  ["SUM(,1)", "SUM(«,»1) Something is missing before “,”."],
  ["Price*2", "«Price»*2 A Property's name goes in brackets: [Price]."],
  [
    "Prize*2",
    "«Prize»*2 “Prize” isn't a function. A Property's name goes in [ ], and text in \" \".",
  ],
  ["[Price]*1,5", "[Price]*1«,»5 “,” doesn't fit here. A number is written with a point: 2.5."],
  ["SUM(1;2)", "SUM(1«;»2) Values are parted by a comma."],
  ['[Status]!="Done"', '[Status]«!=»"Done" “Is not” is written <>.'],
  ["[Price]==1", "[Price]«==»1 “Is” is written with one =."],
  ["[Paid]&&[Paid]", "[Paid]«&&»[Paid] Two conditions go in AND( , )."],
  [
    "[Paid] and [Paid]",
    "[Paid] «and» [Paid] “and” doesn't fit here. Conditions go inside: AND( , ).",
  ],
  ["[Status]=“Done”", '[Status]=«“»Done” Text goes in straight quotes: "Done".'],
  ["[Status]='Done'", "[Status]=«'»Done' Text goes in double quotes: \"Done\"."],
  [
    "[Price] [Amount]",
    "[Price] «[Amount]» “[Amount]” doesn't fit here. A sign such as + or & is missing before it.",
  ],
  ["[Price]#", "[Price]«#» “#” means nothing here."],
  ["{property:price}", "«{»property:price} “{” means nothing here."],
  ["2 👍", "2 «👍» “👍” means nothing here."],
  ["[Spec].", "[Spec]«.» After a dot comes a Property's name in [ ]."],
  ["[Spec].Title", "[Spec].«Title» After a dot comes a Property's name in [ ]."],
  [
    "FILTER([Waits for],TRUE).[Price]",
    "FILTER([Waits for],TRUE)«.»[Price] “.” doesn't fit here. A dot goes right after a name in [ ].",
  ],
])("%s", (line, message) => {
  expect(said(line)).toBe(message);
});

test.each([
  ["[Prise]*2", "«[Prise]»*2 There is no Property called Prise. Did you mean Price?"],
  ["[Something else]", "«[Something else]» There is no Property called Something else."],
  ["[]", "«[]» There is no name in these brackets."],
  ["[Spec].[Area].[x]", "[Spec].[Area].«[x]» A dot follows a link, and Area is text."],
  ["[Price].[x]", "[Price].«[x]» A dot follows a link, and Price is a number."],
  [
    "[About].[Price]",
    "[About].«[Price]» About can hold any Page. Limit it to one Database to read a Property through it.",
  ],
  [
    "COUNTIFS([Tags],1)",
    "«COUNTIFS»([Tags],1) Loom has no function called COUNTIFS. Did you mean COUNTIF?",
  ],
  ["VLOOKUP(1,2,3)", "«VLOOKUP»(1,2,3) Loom has no function called VLOOKUP."],
  ['[Status]="Dome"', '[Status]=«"Dome"» “Dome” isn\'t one of its values: Open, Doing, Done.'],
  [
    'COUNTIF([Tags],"<>nope")',
    'COUNTIF([Tags],«"<>nope"») “nope” isn\'t one of its values: urgent, home, work.',
  ],
  // The sign is what is wrong, whether what follows is a value or not.
  ...['">Done"', '"<=Done"', '">Dome"', '"<D*"'].map((text): [string, string] => [
    `COUNTIF([Waits for].[Status],${text})`,
    `COUNTIF([Waits for].[Status],«${text}») COUNTIF looks for values of Status with = or <> only, not with ${/[<>]=?/.exec(text)![0]}.`,
  ]),
  ['COUNTIF([Status],"<")', 'COUNTIF([Status],«"<"») After < comes a value.'],
  // Nor is it a value when IF, IFS or IFERROR gives the text.
  ...[
    '[Status]=IF([Paid],«"Dome"»,"Open")',
    'IF([Paid],"Open",IFS(TRUE,«"Dome"»))<>[Status]',
    '[Status]=IFERROR(IF([Paid],"Done"),«"Dome"»)',
    'COUNTIF([Status],IF([Paid],"Done",«"Dome"»))',
    'COUNTIF([Status],"<>"&«"Dome"»)',
    'SUMIF([Waits for].[Status],IF([Paid],«"Dome"»),[Waits for].[Price])',
    'IF([Paid],[Status],"none")=«"Dome"»',
  ].map((line): [string, string] => [
    line.replaceAll(/[«»]/g, ""),
    `${line} “Dome” isn't one of its values: Open, Doing, Done.`,
  ]),
  // A sign in one is part of it there, and no sign.
  [
    'COUNTIF([Status],IF([Paid],"<>Done","Open"))',
    'COUNTIF([Status],IF([Paid],«"<>Done"»,"Open")) “<>Done” isn\'t one of its values: Open, Doing, Done.',
  ],
])("%s", (line, message) => {
  expect(said(line)).toBe(message);
});

test.each([
  [
    'IF([Price]>2,"high",1)',
    'IF([Price]>2,"high",«1») This can give text, and here a number. A Formula gives one kind.',
  ],
  [
    "IFS(TRUE,1,TRUE,[Due date])",
    "IFS(TRUE,1,TRUE,«[Due date]») This can give a number, and here a date. A Formula gives one kind.",
  ],
  [
    'IFERROR([Price],"none")',
    'IFERROR([Price],«"none"») This can give a number, and here text. A Formula gives one kind.',
  ],
  ["[Note]*2", "«[Note]»*2 “*” needs a number, and Note is text."],
  ['"5"+1', '«"5"»+1 “+” needs a number, and this is text. A number stands without quotes.'],
  [
    '[Price]="5"',
    '[Price]=«"5"» This compares a number with text. A number stands without quotes.',
  ],
  ['1<"a"', '1<«"a"» This compares a number with text.'],
  ["1=TRUE", "1=«TRUE» This compares a number with yes or no."],
  [
    '[Due date]<"2026-12-28"',
    '[Due date]<«"2026-12-28"» This compares a date with text. A date is written DATE(2026,12,28).',
  ],
  [
    'YEAR("2026-12-27")',
    'YEAR(«"2026-12-27"») YEAR needs a date, and this is text. A date is written DATE(2026,12,27).',
  ],
  [
    "[Due date]*2",
    "«[Due date]»*2 “*” needs a number, and Due date is a date. Days can be added to a date or taken away.",
  ],
  [
    "[Due date]+[Begin]",
    "[Due date]+«[Begin]» “+” after a date needs a number, and Begin is a date.",
  ],
  ["1-[Due date]", "«1»-[Due date] “-” before a date needs a date, and this is a number."],
  ["-[Due date]", "-«[Due date]» “-” needs a number, and Due date is a date."],
  [
    '[Spec]="Alpha"',
    '[Spec]=«"Alpha"» This compares a Page with text. Its title is [Spec].[Title].',
  ],
  ['[Spec]&""', '«[Spec]»&"" “&” joins texts, and Spec is a Page. Its title is [Spec].[Title].'],
  ["[Spec]<[Spec]", "«[Spec]»<[Spec] Pages have no order for “<”. Its title is [Spec].[Title]."],
  [
    'TEXTJOIN(",",TRUE,[Waits for])',
    'TEXTJOIN(",",TRUE,«[Waits for]») TEXTJOIN joins texts, and Waits for holds several Pages. Their titles are [Waits for].[Title].',
  ],
  ["SUM([Note])", "SUM(«[Note]») SUM needs a number, and Note is text."],
  ["SUM([Paid])", "SUM(«[Paid]») SUM needs a number, and Paid is yes or no."],
  [
    "SUM([Waits for].[Paid])",
    "SUM(«[Waits for].[Paid]») SUM needs a number, and Paid holds several answers of yes or no. COUNTIF(values,TRUE) counts those that are checked.",
  ],
  [
    "COUNT([Waits for])",
    "COUNT(«[Waits for]») COUNT counts numbers and dates, and Waits for holds several Pages. COUNTA counts everything.",
  ],
  [
    "MIN([Price],[Due date])",
    "MIN([Price],«[Due date]») This can give a number, and here a date. A Formula gives one kind.",
  ],
  [
    "IF([Price],1,2)",
    "IF(«[Price]»,1,2) IF needs a condition, such as [Price]>2, and Price is a number.",
  ],
  [
    'IF([Tags]="home",1,2)',
    'IF(«[Tags]="home"»,1,2) IF decides once, and this has an answer for each of several Pages or values. AND or OR makes them one.',
  ],
  ["ROUND([Price])", "«ROUND([Price])» This is written: ROUND(number, digits)."],
  ["TODAY(1)", "«TODAY(1)» TODAY needs nothing in its parentheses: TODAY()."],
  ["SUM()", "«SUM()» This is written: SUM(numbers,…)."],
  [
    'SWITCH([Status],"Dome",1)',
    'SWITCH([Status],«"Dome"»,1) “Dome” isn\'t one of its values: Open, Doing, Done.',
  ],
  [
    'SWITCH([Price],"a",1)',
    'SWITCH([Price],«"a"»,1) SWITCH compares with what comes first, so it needs a number, and this is text.',
  ],
  [
    "SWITCH([Tags],1,2)",
    "SWITCH(«[Tags]»,1,2) SWITCH looks one value up, and these are several texts.",
  ],
  [
    'SWITCH(1,2,"a",3)',
    'SWITCH(1,2,"a",«3») This can give text, and here a number. A Formula gives one kind.',
  ],
  [
    'TEXT([Due date],"TT.MM.JJJJ")',
    'TEXT([Due date],«"TT.MM.JJJJ"») “T” means nothing in the pattern of a date. d is its day, m its month and y its year, as in "dd.mm.yyyy", "ddd d mmm" or "mmmm yyyy". Other words go in quotes.',
  ],
  [
    'TEXT([Price],"mmmm")',
    'TEXT([Price],«"mmmm"») “m” means nothing in the pattern of a number. 0 is a digit that always shows and # one that shows if there is one, as in "0.00", "#,##0" or "0%". Other words go in quotes.',
  ],
  ["IFS(TRUE,1,FALSE)", "IFS(TRUE,1,«FALSE») IFS goes in pairs: a condition, then its value."],
  [
    "FILTER([Price],TRUE)",
    "FILTER(«[Price]»,TRUE) FILTER picks from several values, and this is only one.",
  ],
  [
    "COUNTA(FILTER([Tags],TRUE))",
    'COUNTA(FILTER([Tags],«TRUE»)) FILTER needs a condition about each of them, such as [Tasks].[Status]="Done".',
  ],
  [
    'COUNTIF([Waits for].[Price],"many")',
    'COUNTIF([Waits for].[Price],«"many"») This looks for text, and Price holds several numbers.',
  ],
  [
    'COUNTIF([Waits for].[Due date],"<soon")',
    'COUNTIF([Waits for].[Due date],«"<soon"») This looks for text, and Due date holds several dates. A date in quotes is written "2026-12-31".',
  ],
  [
    "COUNTIF([Waits for].[Price],[Note])",
    "COUNTIF([Waits for].[Price],«[Note]») COUNTIF looks through numbers, so it needs a number, and Note is text.",
  ],
  [
    'COUNTIF([Waits for],"T1")',
    'COUNTIF([Waits for],«"T1"») This looks for text, and Waits for holds several Pages. Their titles are [Waits for].[Title].',
  ],
  // Lists of different Pages can't be put together one by one.
  [
    "SUM([Waits for].[Price]*[Spec].[Tasks].[Price])",
    "SUM([Waits for].[Price]*«[Spec].[Tasks].[Price]») These are values of other Pages than the ones before, so there are no pairs to put together.",
  ],
  // Nor can those that one condition picks the Pages of, and then another.
  ...[
    "IF([Price]>5,[Waits for].[Price],[Spec].[Tasks].[Price])*«IF([Price]<5,[Waits for].[Price],[Spec].[Tasks].[Price])»",
    "IFS([Price]>5,[Waits for].[Price],TRUE,[Spec].[Tasks].[Price])*«IFS([Price]<5,[Waits for].[Price],TRUE,[Spec].[Tasks].[Price])»",
    "FILTER(IF([Paid],[Tags],[Waits for].[Title]),«IF([Price]>5,[Tags],[Waits for].[Title])<>[Note]»)",
  ].map((part): [string, string] => [
    `COUNTA(${part.replaceAll(/[«»]/g, "")})`,
    `COUNTA(${part}) These are values of other Pages than the ones before, so there are no pairs to put together.`,
  ]),
  [
    'SUMIF([Status],"Open",[Waits for].[Price])',
    'SUMIF([Status],"Open",«[Waits for].[Price]») SUMIF adds up one number for each value. Here is one value, and Price holds several numbers.',
  ],
  [
    'SUMIF([Status],"Open",IF([Paid],[Waits for].[Price],1))',
    'SUMIF([Status],"Open",«IF([Paid],[Waits for].[Price],1)») SUMIF adds up one number for each value. Here is one value, and this is several numbers.',
  ],
  // A whole line gives one value.
  [
    "[Tags]",
    "«[Tags]» This can be several values, and a Formula gives one. A function such as TEXTJOIN makes one text of them, and COUNTIF counts them.",
  ],
  [
    "[Waits for].[Price]",
    "«[Waits for].[Price]» This can be several values, and a Formula gives one. A function such as SUM or MAX makes one of them.",
  ],
  ['""', '«""» This never gives anything.'],
])("%s", (line, message) => {
  expect(said(line)).toBe(message);
});

/** A line that worked, once a Property it reads is another. */
function later(
  line: string,
  id: string,
  change: Partial<PropertySetup> | "gone for good",
  database = "tasks",
) {
  const { formula } = formulasOf(databases).read(line, { database });
  const setup = databases.map((each): DatabaseSetup => ({
    ...each,
    properties: each.properties.flatMap((property) =>
      property.id !== id ? property : change === "gone for good" ? [] : { ...property, ...change },
    ),
  }));
  const read = formulasOf(setup).open(formula!.stored, { database });
  const { from = 0, to = 0, message, deleted, broken } = read.problem ?? {};
  return { line: read.line, at: read.line.slice(from, to), message, deleted, broken };
}

describe("a Formula that worked", () => {
  test("says which Property was deleted, and what to restore", () => {
    expect(later("[Price]*2", "price", { deleted: true })).toEqual({
      line: "[Price]*2",
      at: "[Price]",
      message: "Price was deleted.",
      deleted: { database: "tasks", property: "price" },
    });
    // Through another Formula as well.
    expect(later("[Total]+1", "price", { deleted: true })).toEqual({
      line: "[Total]+1",
      at: "[Total]",
      message: "Total doesn't work: Price was deleted.",
      deleted: { database: "tasks", property: "price" },
      broken: "total",
    });
    // And through that one again: it names the one at fault, not only its neighbour.
    const more: PropertySetup = {
      id: "more",
      name: "More",
      type: "formula",
      formula: "{property:total}+1",
    };
    const setup = databases.map((each) => ({
      ...each,
      properties: [
        ...each.properties.map((one) => (one.id === "price" ? { ...one, deleted: true } : one)),
        ...(each.id === "tasks" ? [more] : []),
      ],
    }));
    expect(formulasOf(setup).open("{property:more}*2", { database: "tasks" })).toMatchObject({
      line: "[More]*2",
      problem: { message: "Total doesn't work: Price was deleted.", broken: "total" },
    });
    expect(later("[Price]*2", "price", "gone for good")).toMatchObject({
      line: "[#REF!]*2",
      at: "[#REF!]",
      message: "A Property it reads was deleted for good.",
    });
  });

  test("says of which Database one was that it reads through a link", () => {
    expect(later("SUM([Tasks].[Price])", "price", { deleted: true }, "specs")).toMatchObject({
      at: "[Price]",
      message: "Price of Tasks was deleted.",
      deleted: { database: "tasks", property: "price" },
    });
    expect(later("COUNTA([Tasks])", "spec", { deleted: true }, "specs")).toMatchObject({
      message: "Spec of Tasks was deleted.",
    });
    // Those of its own Database need no such word, also through a link.
    expect(later("SUM([Waits for].[Price])", "price", { deleted: true }).message).toBe(
      "Price was deleted.",
    );
  });

  test("says when a Property has another type", () => {
    expect(later("[Price]*2", "price", { type: "text" })).toMatchObject({
      at: "[Price]",
      message: "“*” needs a number, and Price is text.",
    });
    expect(later('[Status]="Done"', "status", { type: "text", values: undefined })).toMatchObject({
      line: '[Status]="#REF!"',
      at: '"#REF!"',
      message: "It names a value of Status, which has none now.",
    });
    expect(later("[Spec].[Title]&[Spec].[Area]", "spec", { linksTo: undefined })).toMatchObject({
      at: "[Area]",
      message: "Spec can hold any Page. Limit it to one Database to read a Property through it.",
    });
    expect(later("[Spec].[Area]", "spec", { linksTo: "odd" })).toMatchObject({
      at: "[Area]",
      message: "Area is a Property of Specs, and Spec doesn't lead there anymore.",
    });
    expect(later("COUNTA([Tasks])", "spec", { linksTo: "odd" }, "specs")).toMatchObject({
      line: "COUNTA([Tasks])",
      at: "[Tasks]",
      message: "Tasks no longer link here: Spec isn't limited to this Database.",
    });
  });

  test("says when a value or a whole Database was deleted", () => {
    const values = [{ id: "open", name: "Open" }];
    expect(later('[Status]="Done"', "status", { values }).message).toBe(
      "It names a value of Status that was deleted.",
    );
    const setup = databases.map((each) => ({ ...each, deleted: each.id === "specs" }));
    const { problem } = formulasOf(setup).read("[Spec].[Area]", { database: "tasks" });
    expect(problem).toMatchObject({
      message: "Specs was deleted.",
      deleted: { database: "specs" },
    });
    const tasks = databases.map((each) => ({ ...each, deleted: each.id === "tasks" }));
    expect(formulasOf(tasks).read("COUNTA([Tasks])", { database: "specs" }).problem).toMatchObject({
      message: "Tasks was deleted.",
      deleted: { database: "tasks" },
    });
  });

  test("works again once it is put right", () => {
    const { formula } = formulasOf(databases).read("[Total]*2", { database: "tasks" });
    expect(formulasOf(databases).open(formula!.stored, { database: "tasks" }).formula).toEqual(
      formula,
    );
  });
});

test("what a stored line names is known whether it works or not", () => {
  const { formula } = formulasOf(databases).read(
    'IF([Status]="Done",[Price]*[Price],LEN([Title]))',
    { database: "tasks" },
  );
  expect(namedIn(formula!.stored)).toEqual(["status", "price"]);
  expect(valuesNamedIn(formula!.stored)).toEqual([{ property: "status", value: "done" }]);
  expect(namedIn("{property:gone}*2")).toEqual(["gone"]);
});

test("the name of a deleted Property is told when it is typed", () => {
  const setup = databases.map((each) => ({
    ...each,
    properties: each.properties.map((property) => ({
      ...property,
      deleted: property.id === "price",
    })),
  }));
  expect(said("[price]*2", "tasks", setup)).toBe("«[price]»*2 Price was deleted.");
});

describe("a Database that whoever writes the line doesn't see", () => {
  const unseen = "You don't see that one.";
  const hide = (id: string, more: PropertySetup[] = []): DatabaseSetup[] =>
    databases.map((each) => ({
      ...each,
      ...(each.id === id ? { unseen } : {}),
      ...(each.id === "tasks" ? { properties: [...each.properties, ...more] } : {}),
    }));
  const area = { id: "its", name: "Its area", type: "formula" as const };
  const stage = [{ ...area, formula: "{property:spec}.{property:area}" }];

  test.each([
    // The same answer to a name that is there and to one that isn't.
    ["[Spec].[Budget]*2", "[Spec].«[Budget]»*2 You don't see that one."],
    ["[Spec].[Budgit]*2", "[Spec].«[Budgit]»*2 You don't see that one."],
    ["COUNTA([Spec].[Tasks])", "COUNTA([Spec].«[Tasks]») You don't see that one."],
    ['[Its area]="App"', '[Its area]=«"App"» You don\'t see that one.'],
    ['[Its area]="Nope"', '[Its area]=«"Nope"» You don\'t see that one.'],
    ['COUNTIF([Its area],"<>App")', 'COUNTIF([Its area],«"<>App"») You don\'t see that one.'],
    ['COUNTIF([Its area],">App")', 'COUNTIF([Its area],«">App"») You don\'t see that one.'],
    // Its Pages can be counted and named, and a Formula that is there can be read.
    ["COUNTA([Spec])&[Spec].[Title]", "It works."],
    ['[Its area]&"!"', "It works."],
  ])("%s", (line, answer) => {
    expect(said(line, "tasks", hide("specs", stage))).toBe(answer);
  });

  test("what links in from there is no name here", () => {
    const setup = hide("tasks");
    const nothing = "COUNTA(«[Tasks]») There is no Property called Tasks.";
    expect(said("COUNTA([Tasks])", "specs", setup)).toBe(nothing);
    const formulas = formulasOf(setup);
    const { items } = formulas.suggest("[", 1, { database: "specs" });
    expect(items.map(({ name }) => name)).not.toContain("Tasks");
    // A line that is kept goes on working, and says whose names are in it.
    expect(formulas.of("open").formula?.kind).toBe("pages");
    expect([...formulas.namesOf("open").own]).toEqual(["tasks"]);
  });

  test("no names of its values are suggested", () => {
    const formulas = formulasOf(hide("specs", stage));
    const line = '[Its area]="';
    expect(formulas.suggest(line, line.length, { database: "tasks" }).items).toEqual([]);
    expect(formulas.suggest("[Spec].[", 8, { database: "tasks" }).items).toHaveLength(1);
  });
});

test("whose names a line says, and those of the Formulas it reads", () => {
  const more: PropertySetup[] = [
    { id: "a", name: "A", type: "formula", formula: "{property:spec}.{property:area}" },
    { id: "b", name: "B", type: "formula", formula: "{property:a}={value:area:app}" },
    { id: "c", name: "C", type: "formula", formula: "{property:a}&{property:gone}" },
  ];
  const formulas = formulasOf(
    databases.map((each) =>
      each.id === "tasks" ? { ...each, properties: [...each.properties, ...more] } : each,
    ),
  );
  const of = (id: string) => {
    const { own, inAll } = formulas.namesOf(id);
    return [[...own].toSorted(), [...inAll].toSorted()];
  };
  expect(of("total")).toEqual([["tasks"], ["tasks"]]);
  expect(of("a")).toEqual([
    ["specs", "tasks"],
    ["specs", "tasks"],
  ]);
  expect(of("b")[0]).toEqual(["specs", "tasks"]);
  expect(of("c")).toEqual([["tasks"], ["specs", "tasks"]]);
});

test("A Button holds no value, so no line reads one, and none is suggested", () => {
  const setup = databases.map((each) =>
    each.id === "tasks"
      ? {
          ...each,
          properties: [...each.properties, { id: "do", name: "Do", type: "button" as const }],
        }
      : each,
  );
  expect(said("[Do]", "tasks", setup)).toBe("«[Do]» Do is a Button, which holds no value.");
  const { items } = formulasOf(setup).suggest("[", 1, { database: "tasks" });
  expect(items.map(({ name }) => name)).not.toContain("Do");
});
