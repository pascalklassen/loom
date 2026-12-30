// What is kept of a line and what is shown of it: ids and names, there and back.

import { describe, expect, test } from "vitest";
import { formulasOf, workOut, type DatabaseSetup, type PropertySetup } from "./index.ts";
import { databases, giving, rows, sourceOf } from "./testing/sample.ts";

const formulas = formulasOf(databases);
const read = (line: string, database = "tasks") => {
  const { formula, problem } = formulas.read(line, { database });
  if (!formula) throw new Error(`${line}: ${problem.message}`);
  return formula;
};

test.each([
  ["[Price]*[Amount]", "{property:price}*{property:amount}"],
  // Spaces stay as they were typed; names, functions and the "=" don't.
  [" = [price] *  [ amount ] ", "{property:price} *  {property:amount}"],
  ["sum( [Price], 2 )", "SUM( {property:price}, 2 )"],
  ["[Title]", "{title}"],
  ["[Spec].[Title]", "{property:spec}.{title}"],
  ["[Spec].[Due date]", "{property:spec}.{property:until}"],
  // A value is kept as itself where it is compared with a Property that has it,
  ['[Status]="Done"', "{property:status}={value:status:done}"],
  ['"done"<>[Status]', "{value:status:done}<>{property:status}"],
  ['OR([Tags]="home")', "OR({property:tags}={value:tags:home})"],
  ['COUNTIF([Tags],"urgent")', "COUNTIF({property:tags},{value:tags:urgent:=})"],
  ['COUNTIF([Tags],"<>urgent")', "COUNTIF({property:tags},{value:tags:urgent:<>})"],
  [
    'SUMIF([Status],"Done",[Price])',
    "SUMIF({property:status},{value:status:done:=},{property:price})",
  ],
  // and as a text anywhere else.
  ['IF([Status]="Done","Done","")', 'IF({property:status}={value:status:done},"Done","")'],
  ['[Note]="Done"', '{property:note}="Done"'],
  ['[Note]="{property:price}"', '{property:note}="{property:price}"'],
])("%s is kept as %s", (line, stored) => {
  expect(read(line).stored).toBe(stored);
  // Opened again it is the same, and so is what is shown of it when read again.
  const opened = formulas.open(stored, { database: "tasks" });
  expect(opened.formula?.stored).toBe(stored);
  expect(read(opened.line).stored).toBe(stored);
});

test("what is shown has the names as they are", () => {
  expect(read(' =sum( [price] , 2)&"x" ').line).toBe('SUM( [Price] , 2)&"x"');
  expect(read('[status]="DONE"').line).toBe('[Status]="Done"');
});

/** The sample with one Property of Tasks changed. */
function changed(id: string, change: Partial<PropertySetup>): DatabaseSetup[] {
  return databases.map((database) => ({
    ...database,
    properties: database.properties.map((each) => (each.id === id ? { ...each, ...change } : each)),
  }));
}

test("renaming a Property, a value or a Database changes only what is shown", () => {
  const { stored } = read('IF([Status]="Done",[Price]&"Price",[Spec].[Title])');
  const renamed = changed("price", { name: "What it costs" }).map((database) => ({
    ...database,
    properties: database.properties.map((each) =>
      each.id === "status"
        ? { ...each, name: "State", values: [{ id: "done", name: 'Really "done"' }] }
        : each,
    ),
  }));
  const later = formulasOf(renamed).open(stored, { database: "tasks" });
  expect(later.line).toBe('IF([State]="Really ""done""",[What it costs]&"Price",[Spec].[Title])');
  expect(later.formula?.stored).toBe(stored);

  const linked = read("COUNTA([Tasks])", "specs").stored;
  const moved = databases.map((each) => (each.id === "tasks" ? { ...each, name: "To do" } : each));
  expect(formulasOf(moved).open(linked, { database: "specs" }).line).toBe("COUNTA([To do])");
});

describe("a name with signs in it", () => {
  test.each([
    ["[Owner's #1]", "o1"],
    ["[Owner''s '#1]", "o1"],
    ["[Größe (cm)]", "o2"],
    ["[GRÖSSE (CM)]", "o2"],
    ["[Cost '[EUR']]", "o3"],
    ['[Say "hi"]&""', "o4"],
    ["[a.b, c:d {e}]", "o5"],
    ["[']", undefined],
    ["['']", "o6"],
    ["[end'']", "o7"],
    ["['][''''#@]", undefined],
    ["['']'['''#'@]", undefined],
    ["['][constructor]", undefined],
    ["[constructor]", "__proto__"],
    ["[__proto__]", undefined],
    ["[toString]", undefined],
  ])("%s", (line, id) => {
    const { formula } = formulas.read(line, { database: "odd" });
    expect(formula?.reads.properties).toEqual(id === undefined ? undefined : [id]);
  });

  test.each(["o1", "o2", "o3", "o4", "o5", "o6", "o7", "o8", "o9", "__proto__"])(
    "%s is shown so that it can be read again",
    (id) => {
      const { line, formula } = formulas.open(`{property:${id}}`, { database: "odd" });
      expect(formula?.stored).toBe(`{property:${id}}`);
      expect(formulas.read(line, { database: "odd" }).formula?.stored).toBe(formula?.stored);
    },
  );

  test.each([
    ['[Kind]="the ""best"""', "{property:o9}={value:o9:k':1'}}"],
    ['[Kind]="<5"', "{property:o9}={value:o9:k2}"],
    // Excel's way to say that a sign in front is none.
    ['COUNTIF([Kind],"=<5")', "COUNTIF({property:o9},{value:o9:k2:=})"],
    ['[Kind]="__proto__"', "{property:o9}={value:o9:__proto__}"],
  ])("a value with signs in it: %s", (line, stored) => {
    const { formula } = formulas.read(line, { database: "odd" });
    expect(formula).toMatchObject({ line, stored });
  });

  // Every name that can be put together from the signs that matter, up to four.
  test("any other", () => {
    const signs = ["[", "]", "'", "#", "a", '"', "{", "}", ":"];
    const wrong: string[] = [];
    let names = [""];
    for (let length = 1; length <= 4; length += 1) {
      names = names.flatMap((name) => signs.map((sign) => name + sign));
      const properties = names.map((name, index): PropertySetup => ({
        id: `${name}${index}`,
        name,
        type: "number",
      }));
      const all = formulasOf([{ id: "db", name: "All", properties }]);
      for (const { id } of properties) {
        const stored = `{property:${id.replaceAll(/[{}:']/g, "'$&")}}*2`;
        const { line } = all.open(stored, { database: "db" });
        const again = all.read(line, { database: "db" }).formula;
        if (again?.reads.properties[0] !== id) wrong.push(`${id} became ${line}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("names that could mean two things", () => {
  const two: DatabaseSetup[] = [
    {
      id: "one",
      name: "Tasks",
      properties: [
        { id: "a", name: "Title", type: "number" },
        { id: "b", name: "price", type: "number" },
        { id: "c", name: "Price", type: "number" },
        { id: "d", name: "Tasks", type: "text" },
        { id: "e", name: "", type: "number" },
      ],
    },
    {
      id: "two",
      name: "Tasks",
      properties: [{ id: "f", name: "For", type: "pages", linksTo: "one" }],
    },
    {
      id: "three",
      name: "Tasks",
      properties: [{ id: "g", name: "For", type: "pages", linksTo: "one" }],
    },
    {
      id: "four",
      name: "Notes",
      properties: [{ id: "h", name: "For", type: "pages", linksTo: "one" }],
    },
  ];
  const all = formulasOf(two);
  test.each([
    ["{property:a}", "[Title]"],
    ["{title}", "[Page title]"],
    ["{property:b}", "[price]"],
    ["{property:c}", "[Price]"],
    ["{property:d}", "[Tasks]"],
    ["{property:e}", "[Untitled]"],
    ["{linked:f}", "[Tasks, For]"],
    ["{linked:g}", "[Tasks, For 2]"],
    ["{linked:h}", "[Notes]"],
  ])("%s is shown as %s, and read as that again", (stored, line) => {
    expect(all.open(stored, { database: "one" }).line).toBe(line);
    expect(all.read(line, { database: "one" }).formula?.stored).toBe(stored);
  });
});

/** A Database whose Pages' titles are called Book. */
const books = (more: Partial<DatabaseSetup> = {}): DatabaseSetup => ({
  id: "books",
  name: "Books",
  titleName: "Book",
  properties: [{ id: "next", name: "Next", type: "pages", linksTo: "books", single: true }],
  ...more,
});
describe("a title that has another name", () => {
  const place = { database: "books" };
  const line = (typed: string, ...all: DatabaseSetup[]) =>
    formulasOf(all).read(typed, place).formula?.line;

  test("is read and shown by it, and lines that are kept follow", () => {
    expect(formulasOf([books()]).open("{property:next}.{title}", place).line).toBe("[Next].[Book]");
    expect(line("[book]", books())).toBe("[Book]");
    expect(
      formulasOf([books()])
        .suggest("[B", 2, place)
        .items.map(({ name }) => name),
    ).toEqual(["Book", "Books", "ALL([Books])"]);
  });

  test("is found as [Title] too, unless a Property has that name", () => {
    expect(line("[Title]", books())).toBe("[Book]");
    const both = books({ properties: [{ id: "title", name: "Title", type: "text" }] });
    expect(formulasOf([both]).read("[Title]&[Book]", place).formula?.stored).toBe(
      "{property:title}&{title}",
    );
  });

  test("keeps that name to itself where its Database isn't seen", () => {
    const shelf: DatabaseSetup = {
      id: "shelf",
      name: "Shelf",
      properties: [{ id: "holds", name: "Holds", type: "pages", linksTo: "books", single: true }],
    };
    const both = formulasOf([shelf, books({ unseen: "You don't see that one." })]);
    const at = { database: "shelf" };
    expect(both.open("{property:holds}.{title}", at).line).toBe("[Holds].[Title]");
    expect(both.read("[Holds].[Book]", at).problem?.message).toBe("You don't see that one.");
  });
});

test("a value is found by the name it has now", () => {
  const given = giving(
    "tasks",
    undefined,
    changed("status", {
      values: [{ id: "done", name: "Finished" }],
    }),
  );
  expect(given("[Status]")).toBe("Finished");
  expect(given('[Status]="Finished"')).toBe(true);
  expect(given('IF([Status]="Finished","Done","")')).toBe("Done");
});

/** A Database whose Kind has these values. */
const named = (type: PropertySetup["type"], ...values: string[]): DatabaseSetup[] => [
  {
    id: "db",
    name: "Things",
    properties: [
      { id: "k", name: "Kind", type, values: values.map((name, at) => ({ id: `v${at}`, name })) },
      { id: "links", name: "Links", type: "pages", linksTo: "db" },
    ],
  },
];
describe("a value whose name could be taken for something else", () => {
  const place = { database: "db" };
  const kinds = "[Links].[Kind]";

  // Which value a line means, and whether it means all the others.
  test.each([
    // What has a sign in front is read as Excel reads it, though a value is called like all of it.
    ['"<>5"', ["5", "<>5"], '"<>5"', "v0:<>"],
    ['"=5"', ["5", "=5"], '"5"', "v0:="],
    ['"=<>5"', ["5", "<>5"], '"=<>5"', "v1:="],
    ['"==5"', ["5", "=5"], '"==5"', "v1:="],
    ['"<><>5"', ["5", "<>5"], '"<><>5"', "v1:<>"],
    ['"D~*"', ["Done", "D*"], '"D~*"', "v1:="],
    ['"<>why~?"', ["Why?"], '"<>Why~?"', "v0:<>"],
    ['"a~~~*"', ["a~*"], '"a~~~*"', "v0:="],
    ['"a~b"', ["a~b"], '"a~b"', "v0:="],
    // When it can mean nothing else, the name alone does, and is shown as it has to be written.
    ['"<5"', ["<5"], '"=<5"', "v0:="],
    ['"<>5"', ["<>5"], '"=<>5"', "v0:="],
    ['"untitled"', ["Done", ""], '"Untitled"', "v1:="],
  ])("COUNTIF looks for %s among %j", (text, values, shown, meant) => {
    const { formula } = formulasOf(named("choice", ...values)).read(
      `COUNTIF(${kinds},${text})`,
      place,
    );
    expect(formula?.line).toBe(`COUNTIF(${kinds},${shown})`);
    expect(formula?.stored).toContain(`{value:k:${meant}}`);
  });

  test.each(['"D*"', '"<>D?ne"', '""', '"<>"', '"="'])("%s is no value, now or later", (text) => {
    const line = `COUNTIF(${kinds},${text})`;
    const { stored } = formulasOf(named("status", "Done", "Open")).read(line, place).formula!;
    expect(stored).toContain(text);
    const later = formulasOf(named("status", "Done", "Open", "D*", "D?ne", "", "<>", "="));
    expect(later.open(stored, place)).toMatchObject({ line, formula: { stored } });
  });

  const names = [
    "<>Done",
    "=5",
    "<",
    ">=x",
    "=",
    "<>",
    "a*",
    "~",
    "~~?",
    "*",
    "",
    "  ",
    'a "b"',
    "=",
  ];
  test("whatever it is renamed to, the line means the same one", () => {
    const lines = [
      '[Kind]="Done"',
      '"Done"<>[Kind]',
      `COUNTIF(${kinds},"Done")>0`,
      `COUNTIF(${kinds},"<>Done")>0`,
      `COUNTIF(${kinds},IF([Kind]="Open","Done"))>0`,
      '[Kind]=IF([Kind]="Open","Done","Open")',
      'IFERROR([Kind],"Done")="Done"',
    ];
    const source = sourceOf({
      a: { k: "v0", links: ["a", "b", "c"] },
      b: { k: "v1", links: ["b"] },
      c: { links: ["a", "a", "c"] },
    });
    const before = formulasOf(named("choice", "Done", "Open"));
    for (const line of lines) {
      const { formula } = before.read(line, place);
      const values = (of: typeof formula) =>
        ["a", "b", "c"].map((page) => workOut(source)(of!, page).value);
      for (const name of names) {
        const after = formulasOf(named("choice", name, "Open"));
        const opened = after.open(formula!.stored, place);
        expect(opened.formula?.stored).toBe(formula!.stored);
        expect(after.read(opened.line, place).formula?.stored).toBe(formula!.stored);
        expect([line, name, ...values(opened.formula)]).toEqual([line, name, ...values(formula)]);
      }
    }
  });

  test("one without a name is called Untitled, and isn't empty", () => {
    const source = sourceOf({ a: { k: "v0" }, b: {} });
    for (const type of ["choice", "status"] as const) {
      const { formula } = formulasOf(named(type, "")).read("[Kind]", place);
      expect(workOut(source)(formula!, "a")).toEqual({ value: "Untitled" });
      expect(workOut(source)(formula!, "b")).toEqual({ value: null });
    }
  });

  test("a suggested one is put in as it has to be written", () => {
    const all = formulasOf(named("choice", "Done", "<>Done", "Why?", ""));
    const texts = (line: string) =>
      all
        .suggest(line, line.length, place)
        .items.filter(({ is }) => is === "value")
        .map(({ text }) => text);
    expect(texts(`COUNTIF(${kinds},`)).toEqual(['"Done"', '"=<>Done"', '"Why~?"', '"Untitled"']);
    expect(texts("[Kind]=")).toEqual(['"Done"', '"<>Done"', '"Why?"', '"Untitled"']);
  });
});

test("a text that IF, IFS or IFERROR gives follows the value it is compared with", () => {
  const renamed = changed("status", {
    values: [
      { id: "open", name: "Open" },
      { id: "done", name: "Finished" },
    ],
  });
  for (const [line, value] of [
    ['[Status]=IF([Paid],"Done","Open")', true],
    ['IF([Paid],IF(FALSE,"Open","done"))=[Status]', true],
    ['[Status]<>IFS([Price]>2,"Done",TRUE,"Open")', false],
    ['IFERROR(IF([Price]/0>1,"Open"),"Done")=[Status]', true],
    ['IF([Paid],[Status],"Done")="Done"', true],
    ['IF([Price]=0,[Status],"Done")="Done"', true],
    ['COUNTIF([Status],IF([Paid],"Done","Open"))', 1],
    ['COUNTIF([Status],"<>"&IF([Paid],"Done","Open"))', 0],
    ['COUNTIF([Status],"<>"&"Done")', 0],
    ['COUNTIF(IF([Price]=0,[Status],"Done"),"<>Done")', 0],
    ['SUMIF([Status],IFERROR("Done",""),[Price])', 10],
  ] as const) {
    const { stored } = read(line);
    expect([line, giving("tasks")(line)]).toEqual([line, value]);
    const later = formulasOf(renamed).open(stored, { database: "tasks" });
    expect(later.line).toContain('"Finished"');
    expect(later.line).not.toMatch(/"done"/i);
    expect([line, workOut(sourceOf(rows))(later.formula!, "t1").value]).toEqual([line, value]);
  }
});

test("a text that can be compared with another text needn't be a value", () => {
  for (const [line, value] of [
    // Here it is what the other side gives instead of a value,
    ['IF([Price]>99,[Status],"none")="none"', true],
    ['COUNTIF(IF([Price]>99,[Status],"none"),"none")', 1],
    // and here a Note can be anything.
    ['IF([Price]>99,[Status],[Note])="Hello"', true],
    ['[Note]=IF([Paid],"Hello","Done")', true],
    ['IF([Status]="Done",IF([Paid],"Fine","Late"),"")', "Fine"],
  ] as const) {
    expect([line, giving("tasks")(line)]).toEqual([line, value]);
  }
});
