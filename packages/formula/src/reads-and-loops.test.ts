// What a Formula reads, and Formulas that would read themselves.

import { describe, expect, test } from "vitest";
import { formulasOf, type DatabaseSetup } from "./index.ts";
import { databases } from "./testing/sample.ts";

const formulas = formulasOf(databases);
const none = { properties: [], databases: [], links: [], titles: false, today: false };

test.each([
  ["1+1", "tasks", none],
  [
    "[Price]*[Price]+[Amount]",
    "tasks",
    { ...none, properties: ["price", "amount"], databases: ["tasks"] },
  ],
  [
    "[Due date]<TODAY()",
    "tasks",
    { ...none, properties: ["due"], databases: ["tasks"], today: true },
  ],
  ["[Title]", "tasks", { ...none, titles: true }],
  [
    "[Spec].[Title]&[Spec].[Area]",
    "tasks",
    {
      ...none,
      properties: ["spec", "area"],
      databases: ["tasks", "specs"],
      links: [{ property: "spec", way: "out" }],
      titles: true,
    },
  ],
  [
    "SUM([Tasks].[Price])",
    "specs",
    {
      ...none,
      properties: ["price", "spec"],
      databases: ["tasks"],
      links: [{ property: "spec", way: "in" }],
    },
  ],
])("%s", (line, database, reads) => {
  const { formula } = formulas.read(line, { database });
  expect(formula?.reads).toEqual(reads);
  expect(formula?.readsInAll).toEqual(reads);
});

test("what another Formula reads is told apart", () => {
  const { formula } = formulas.read("SUM([Open Tasks].[Total])", { database: "specs" });
  expect(formula?.reads.properties).toEqual(["open", "total"]);
  expect(new Set(formula?.readsInAll.properties)).toEqual(
    new Set(["open", "total", "price", "amount", "status", "spec"]),
  );
  expect(formula?.readsInAll.links).toEqual([{ property: "spec", way: "in" }]);
});

test.each([
  ["[Price]", "tasks", "number", undefined],
  ["[Site]", "tasks", "text", undefined],
  ["[Status]", "tasks", "text", undefined],
  ["TODAY()", "tasks", "date", undefined],
  ["[Paid]", "tasks", "checkbox", undefined],
  ["[Spec]", "tasks", "pages", "specs"],
  ["[About]", "tasks", "pages", undefined],
  ["[Open Tasks]", "specs", "pages", "tasks"],
  ['IF([Paid],[Waits for],"")', "tasks", "pages", "tasks"],
])("%s gives one kind: %3$s", (line, database, kind, from) => {
  const { formula } = formulas.read(line, { database });
  expect(formula).toMatchObject({ kind });
  expect(formula?.database).toBe(from);
});

const formulasOfThem = (all: Record<string, string>) =>
  Object.entries(all).map(([id, formula]) => ({
    id,
    name: id.toUpperCase(),
    type: "formula" as const,
    formula,
  }));

/** Tasks wait for Tasks and are for a Spec; each Formula is given by its line. */
function setup(tasks: Record<string, string>, specs: Record<string, string> = {}): DatabaseSetup[] {
  return [
    {
      id: "tasks",
      name: "Tasks",
      properties: [
        { id: "price", name: "Price", type: "number" },
        { id: "waits", name: "Waits for", type: "pages", linksTo: "tasks" },
        { id: "spec", name: "Spec", type: "pages", linksTo: "specs", single: true },
        ...formulasOfThem(tasks),
      ],
    },
    { id: "specs", name: "Specs", properties: formulasOfThem(specs) },
  ];
}

describe("a Formula never reads itself", () => {
  test("neither right away", () => {
    const { problem } = formulasOf(setup({ a: "1" })).read("[A]+1", {
      database: "tasks",
      property: "a",
    });
    expect(problem).toMatchObject({ message: "A would read itself.", from: 0, to: 3, loop: ["a"] });
  });

  test("nor through others, which are named", () => {
    const all = formulasOf(setup({ a: "1", b: "{property:a}+1", c: "{property:b}*2" }));
    const { problem } = all.read("1+[C]", { database: "tasks", property: "a" });
    expect(problem).toMatchObject({
      message: "A would read itself: it reads C, which reads B, which reads A.",
      from: 2,
      to: 5,
      loop: ["a", "c", "b"],
    });
    // The same line as another Property is fine.
    expect(all.read("1+[C]", { database: "tasks" }).problem).toBeUndefined();
  });

  test("nor through links, out and in", () => {
    const own = formulasOf(setup({ a: "1" }));
    const at = { database: "tasks", property: "a" };
    expect(own.read("SUM([Waits for].[A])", at).problem?.loop).toEqual(["a"]);
    expect(own.read("SUM([Tasks].[A])", at).problem?.loop).toEqual(["a"]);
    const two = formulasOf(setup({ share: "1" }, { sum: "SUM({linked:spec}.{property:share})" }));
    expect(
      two.read("[Price]/[Spec].[SUM]", { database: "tasks", property: "share" }).problem,
    ).toMatchObject({
      message: "SHARE would read itself: it reads SUM, which reads SHARE.",
      loop: ["share", "sum"],
    });
  });

  test("and those that already do say so, each from its own side", () => {
    const all = formulasOf(
      setup({
        a: "{property:b}",
        b: "{property:c}",
        c: "{property:a}+{property:d}",
        d: "{property:b}",
        outside: "{property:a}",
        fine: "1",
        self: "{property:self}",
      }),
    );
    expect(all.of("a").problem?.loop).toEqual(["a", "b", "c"]);
    expect(all.of("b").problem?.loop).toEqual(["b", "c", "a"]);
    expect(all.of("c").problem?.loop).toEqual(["c", "a", "b"]);
    expect(all.of("d").problem?.loop).toEqual(["d", "b", "c"]);
    expect(all.of("self").problem?.loop).toEqual(["self"]);
    expect(all.of("outside").problem).toMatchObject({
      message: "A doesn't work: A would read itself: it reads B, which reads C, which reads A.",
      broken: "a",
    });
    expect(all.of("fine").formula?.kind).toBe("number");
    expect(all.of("price").problem?.message).toBe("Nothing is written yet.");
    expect(all.of("nobody").problem?.message).toBe("Nothing is written yet.");
  });
});
