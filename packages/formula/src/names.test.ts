// What is kept of a line and what is shown of it: ids and names, there and back.

import { describe, expect, test } from "vitest";
import { formulasOf, type DatabaseSetup, type PropertySetup } from "./index.ts";
import { databases, giving } from "./testing/sample.ts";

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
  ['COUNTIF([Tags],"urgent")', "COUNTIF({property:tags},{value:tags:urgent})"],
  ['COUNTIF([Tags],"<>urgent")', "COUNTIF({property:tags},{value:tags:urgent:<>})"],
  [
    'SUMIF([Status],"Done",[Price])',
    "SUMIF({property:status},{value:status:done},{property:price})",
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
    ['COUNTIF([Kind],"<5")', "COUNTIF({property:o9},{value:o9:k2})"],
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
