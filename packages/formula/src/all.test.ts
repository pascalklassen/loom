// Formulas over every row of a Database, whether anything links to it or not.

import { describe, expect, test } from "vitest";
import { formulasOf, namedIn, workOut, type DatabaseSetup } from "./index.ts";
import { databases, giving, rows, sourceOf } from "./testing/sample.ts";

const ofOdd = giving("odd");

test.each([
  ["COUNTA(ALL([Tasks]))", 5],
  ["COUNTA(ALL([specs]))", 2],
  ["SUM(ALL([Tasks]).[Price])", 26],
  // What a Formula gives in each row, and what a link of theirs leads to.
  ["SUM(ALL([Tasks]).[Total])", 49],
  ["SUM(ALL([Specs]).[Main Task].[Price])", 4],
  ["COUNTA(ALL([Specs]).[Tasks])", 5],
  ['COUNTIF(ALL([Tasks]).[Status],"Done")/COUNTA(ALL([Tasks]))', 0.6],
  ['SUMIF(ALL([Tasks]).[Status],"Done",ALL([Tasks]).[Price])', 19],
  ['SUM(FILTER(ALL([Tasks]).[Price],ALL([Tasks]).[Status]<>"Done"))', 7],
  ['FILTER(ALL([Tasks]),ALL([Tasks]).[Status]<>"Done")', ["t2", "t5"]],
  ['FILTER(ALL([Tasks]),ALL([Tasks]).[Tags]="home")', ["t1"]],
  ["SUM(ALL([Tasks]).[Price]*ALL([Tasks]).[Amount])", 49],
  ["MAX(ALL([Tasks]).[Due date])", "2026-12-30"],
  ['TEXTJOIN(", ",TRUE,ALL([Specs]).[Title])', "Alpha, Beta"],
])("%s gives %j to a row that nothing links to", (line, value) => {
  expect(ofOdd(line, "o")).toEqual(value);
});

test("a row picks those that go with it", () => {
  const ofSpec = giving("specs");
  const line = "SUM(FILTER(ALL([Tasks]).[Price],ALL([Tasks]).[Due date]<[Due date]))";
  expect(ofSpec(line, "alpha")).toBe(23);
  // One without a day has none before it.
  expect(ofSpec(line, "gamma")).toBe(0);
  const share = "[Price]/SUM(ALL([Tasks]).[Price])";
  expect(giving("tasks")(share, "t1")).toBeCloseTo(10 / 26, 10);
});

test("what is the same for every row is worked out once", () => {
  let asked = 0;
  const source = sourceOf(rows);
  const counting = {
    ...source,
    value: (page: string, property: string) => {
      asked += 1;
      return source.value(page, property);
    },
  };
  const { formula } = formulasOf(databases).read("[Price]&SUM(ALL([Tasks]).[Price])*2", {
    database: "tasks",
  });
  const work = workOut(counting);
  expect(work(formula!, "t1").value).toBe("1052");
  const first = asked;
  expect(work(formula!, "t2").value).toBe("452");
  expect(asked - first).toBe(1);
});

const read = (line: string, setup: readonly DatabaseSetup[] = databases, database = "odd") =>
  formulasOf(setup).read(line, { database });

describe("names", () => {
  test("it is kept by id, and shown by today's name", () => {
    const { formula } = read("sum( all([TASKS]).[price] )");
    expect(formula?.stored).toBe("SUM( ALL({database:tasks}).{property:price} )");
    expect(formula?.line).toBe("SUM( ALL([Tasks]).[Price] )");
    expect(formula?.reads).toMatchObject({ databases: ["tasks"], properties: ["price"] });
    expect(namedIn(formula!.stored)).toEqual(["price"]);
    const renamed = databases.map((each) =>
      each.id === "tasks" ? { ...each, name: "A]b" } : each,
    );
    const { line } = formulasOf(renamed).open(formula!.stored, { database: "odd" });
    expect(line).toBe("SUM( ALL([A']b]).[Price] )");
    expect(read(line, renamed).formula?.stored).toBe(formula!.stored);
  });

  test("the address of a Database is a name for it too", () => {
    expect(read("COUNTA(ALL([/pages/tasks]))").line).toBe("COUNTA(ALL([Tasks]))");
  });

  test("the title of its rows is called as they call it", () => {
    const named = databases.map((each) =>
      each.id === "tasks" ? { ...each, titleName: "What" } : each,
    );
    const { formula, line } = read('TEXTJOIN(",",TRUE,ALL([Tasks]).[Title])', named);
    expect(line).toBe('TEXTJOIN(",",TRUE,ALL([Tasks]).[What])');
    expect(formula).toBeDefined();
  });

  test("two of one name are told apart by a number, and neither is guessed", () => {
    const two: DatabaseSetup[] = [
      ...databases,
      { id: "a", name: "tasks", properties: [{ id: "x", name: "Where", type: "text" }] },
      { id: "b", name: "Tasks 1", properties: [] },
    ];
    expect(read("COUNTA(ALL([Tasks]))", two).problem?.message).toBe(
      "Several Databases are called Tasks: [tasks 2] has Where, [Tasks 3] has Price, Amount, Note and more.",
    );
    expect(read("COUNTA(ALL([tasks 2]))", two).formula?.stored).toBe("COUNTA(ALL({database:a}))");
    expect(read("COUNTA(ALL([Tasks 3]))", two).formula?.stored).toBe(
      "COUNTA(ALL({database:tasks}))",
    );
  });

  test("one that isn't seen can't be told from one that isn't there", () => {
    const unseen = databases.map((each) =>
      each.id === "tasks" ? { ...each, unseen: "Not for you." } : each,
    );
    const said = (line: string) => read(line, unseen).problem?.message;
    expect(said("COUNTA(ALL([Tasks]))")).toBe("There is no Database called Tasks.");
    expect(said("COUNTA(ALL([/pages/tasks]))")).toBe("There is no Database called /pages/tasks.");
    expect(said("COUNTA([Tasks])")).toBe("There is no Property called Tasks.");
    // One that is kept goes on, and says whose name it has.
    const all = formulasOf(
      unseen.map((each) =>
        each.id === "odd"
          ? {
              ...each,
              properties: [
                { id: "f", name: "F", type: "formula", formula: "COUNTA(ALL({database:tasks}))" },
              ],
            }
          : each,
      ),
    );
    expect(all.of("f").formula).toBeDefined();
    expect([...all.namesOf("f").own]).toEqual(["tasks"]);
  });

  test("one in a Template is a name only in there", () => {
    const within = databases.map((each) =>
      each.id === "tasks" ? { ...each, within: "template" } : each,
    );
    expect(read("COUNTA(ALL([Tasks]))", within).problem).toBeDefined();
    expect(read("COUNTA(ALL([Tasks]))", within, "tasks").formula).toBeDefined();
    expect(read("COUNTA(ALL([Specs]))", within, "tasks").formula).toBeDefined();
  });

  test("one in the Trash says so, by its name and once it was kept", () => {
    const gone = databases.map((each) => (each.id === "tasks" ? { ...each, deleted: true } : each));
    const problem = { message: "Tasks was deleted.", deleted: { database: "tasks" } };
    expect(read("COUNTA(ALL([Tasks]))", gone).problem).toMatchObject(problem);
    const { line, problem: later } = formulasOf(gone).open("COUNTA(ALL({database:tasks}))", {
      database: "odd",
    });
    expect(line).toBe("COUNTA(ALL([Tasks]))");
    expect(later).toMatchObject(problem);
    const forGood = databases.filter(({ id }) => id !== "tasks");
    expect(
      formulasOf(forGood).open("COUNTA(ALL({database:tasks}))", { database: "odd" }).problem,
    ).toMatchObject({ message: "The Database it reads was deleted for good.", gone: true });
  });
});

test("a Formula that would add itself up is refused", () => {
  const place = { database: "tasks", property: "total" };
  expect(formulasOf(databases).read("SUM(ALL([Tasks]).[Total])", place).problem?.message).toBe(
    "Total would read itself.",
  );
});

test.each([
  [
    "ALL(Tasks)",
    "«Tasks» ALL needs the name of a Database in [ ], and nothing else: ALL([Tasks]).",
  ],
  ["ALL()", "«)» ALL needs"],
  ["ALL([Tasks],[Specs])", "«,» ALL needs"],
  ["COUNTA(ALL([Tasks])", "«COUNTA» COUNTA has no ) at its end."],
  ["COUNTA(ALL([Tasks]", "«ALL» ALL has no ) at its end."],
  ["COUNTA(ALL([Task]))", "«[Task]» There is no Database called Task. Did you mean Tasks?"],
  ["ALL([Tasks]).[Prise]", "«[Prise]» There is no Property called Prise. Did you mean Price?"],
  ["ALL([Tasks]).[Price]", "«ALL([Tasks]).[Price]» This can be several values,"],
  [
    "ALL([Tasks])&1",
    "«ALL([Tasks])» “&” joins texts, and this is several Pages. Their titles are ALL([Tasks]).[Title].",
  ],
  ["COUNTA([Tasks])", "«[Tasks]» No Tasks link here. ALL([Tasks]) is every row of that Database."],
])("%s says what is wrong", (line, wanted) => {
  const { problem, line: said } = formulasOf(databases).read(line, { database: "odd" });
  const { from, to, message } = problem!;
  expect(`«${said.slice(from, to)}» ${message}`.slice(0, wanted.length)).toBe(wanted);
});

const at = (line: string) => {
  const caret = line.indexOf("|");
  const { items } = formulasOf(databases).suggest(line.replace("|", ""), caret, {
    database: "specs",
  });
  return items;
};
const names = (line: string) => at(line).map(({ name }) => name);

describe("suggestions", () => {
  test.each([
    ["ALL(|", ["Tasks", "Specs", "Odd"]],
    ["ALL(ta|", ["Tasks"]],
    ["ALL([s|", ["Specs", "Tasks"]],
    ["SUM(ALL([Tasks]).[pr|", ["Price"]],
    ["SUM(ALL([Tasks]).|", names("[Tasks].|")],
    ['COUNTIF(ALL([Tasks]).[Status],"d|', ["Doing", "Done"]],
    ['ALL([Tasks]).[Status]="d|', ["Doing", "Done"]],
    // One that nothing links to is offered once it is begun.
    ["COUNTA([od|", ["ALL([Odd])"]],
    ["COUNTA([ta|", ["Tasks", "Main Task", "Open Tasks", "ALL([Tasks])"]],
  ])("%s: %j", (line, wanted) => {
    expect(names(line)).toEqual(wanted);
  });

  test("one is put in with its brackets", () => {
    const [item] = at("COUNTA(ALL([ta|))");
    expect(item).toMatchObject({
      text: "[Tasks])",
      from: 11,
      about: "Price, Amount, Note and more",
    });
    expect(
      "COUNTA(ALL([ta))".slice(0, item!.from) + item!.text + "COUNTA(ALL([ta))".slice(item!.to),
    ).toBe("COUNTA(ALL([Tasks]))");
  });
});
