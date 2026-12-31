// How long a window needs to show 1,000 rows with 5 Formulas in a View that filters by
// one and sorts by another: all of it is worked out anew whenever the Database changes.
// Then 5,000 specs with three Formulas each over the 25,000 Tasks that link to them, all
// of them asked for, as a View that sorts by one does. The limits leave room for a machine
// that is slow, or busy with other tests.

import type { Property, RowValues } from "@loom/contract";
import { expect, test } from "vitest";
import { newView, rowsOf, valueInWords, workedOut } from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

const today = "2026-12-29";
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type,
  deleted: false,
  ...more,
});
const line = (id: string, formula: string) => property(id, "formula", { formula });
const setup = {
  properties: [
    property("price", "number"),
    property("amount", "number"),
    property("due", "date"),
    property("waits", "pages", { linksTo: "boats" }),
    line("total", "{property:price}*{property:amount}"),
    line("taxed", "ROUND({property:total}*1.19,2)"),
    line("late", "AND({property:due}<TODAY(),{property:total}>50)"),
    line("behind", "SUM({property:waits}.{property:total})"),
    line(
      "said",
      '{title}&": "&IF({property:late},"late","fine")&IF({property:behind}>90," and waits","")',
    ),
  ],
};
const pages = Array.from({ length: 1000 }, (_, index) => ({
  id: `row${index}`,
  title: `Row ${index}`,
  parentId: "boats",
  ...untouched,
}));
const held = new Map<string, RowValues>(
  pages.map(({ id }, index) => [
    id,
    {
      price: (index * 7919) % 100,
      amount: 1 + (index % 5),
      due: `2026-12-${String(1 + (index % 31)).padStart(2, "0")}`,
      waits: [`row${(index * 31) % 1000}`, `row${(index * 17) % 1000}`],
    },
  ]),
);
const view = newView(
  {
    name: "Table",
    filters: [{ property: "late", test: "ticked" }],
    sorts: [{ property: "taxed", down: true }],
    shown: setup.properties.map(({ id }) => id),
  },
  0,
  "view",
);

test("1,000 rows with 5 Formulas, filtered by one and sorted by one", () => {
  const measure = () => {
    const start = performance.now();
    const { setup: known, valuesOf } = workedOut({
      id: "boats",
      name: "Boats",
      setup,
      others: [],
      valuesOf: (id) => held.get(id) ?? {},
      pages: () => pages,
      momentAt,
      today,
    });
    const rows = rowsOf(pages, { setup: known, view, valuesOf, today });
    const words = rows
      .slice(0, 50)
      .map(({ id }) =>
        known.properties.map((each) => valueInWords(each, valuesOf(id)[each.id] ?? null)),
      );
    return { took: performance.now() - start, rows, words };
  };
  const { took: first, rows, words } = measure();
  const { took } = measure();
  console.log(`1,000 rows with 5 Formulas: ${Math.round(first)} ms, then ${Math.round(took)} ms`);
  const late = pages.filter((_, index) => {
    return (index % 31) + 1 < 29 && ((index * 7919) % 100) * (1 + (index % 5)) > 50;
  });
  expect(rows).toHaveLength(late.length);
  expect(words[0]!.at(-1)).toMatch(/^Row \d+: late/);
  expect(took).toBeLessThan(500);
});

test("15,000 Formulas over 25,000 Tasks in another Database, sorted by one", () => {
  const specs = Array.from({ length: 5000 }, (_, index) => ({
    id: `spec${index}`,
    title: `Spec ${index}`,
    parentId: "specs",
    ...untouched,
  }));
  const tasks = Array.from({ length: 25_000 }, (_, index) => ({
    id: `task${index}`,
    title: `Task ${index}`,
    ...untouched,
    parentId: "tasks",
  }));
  const work = new Map<string, RowValues>(
    tasks.map(({ id }, index) => [
      id,
      {
        spec: [`spec${(index * 7919) % 5000}`],
        status: index % 3 === 0 ? "done" : "open",
        hours: index % 9,
        until: `2026-12-${String(1 + (index % 31)).padStart(2, "0")}`,
      },
    ]),
  );
  const options = ["open", "done"].map((id, position) => ({
    id,
    name: id,
    position,
    deleted: false,
  }));
  const others = [
    {
      id: "tasks",
      name: "Tasks",
      properties: [
        property("spec", "pages", { linksTo: "specs" }),
        property("status", "choice", { options }),
        property("hours", "number"),
        property("until", "date"),
        line("left", "IF({property:status}={value:status:done},0,{property:hours})"),
      ],
    },
  ];
  const ofSpecs = {
    properties: [
      line(
        "share",
        "COUNTIF({linked:spec}.{property:status},{value:status:done:=})/COUNTA({linked:spec})",
      ),
      line("toDo", "SUM({linked:spec}.{property:left})"),
      line(
        "late",
        "COUNTA(FILTER({linked:spec},({linked:spec}.{property:until}<TODAY())*({linked:spec}.{property:status}<>{value:status:done})))",
      ),
    ],
  };
  const all = [...specs, ...tasks];
  const measure = () => {
    const start = performance.now();
    const { setup: known, valuesOf } = workedOut({
      id: "specs",
      name: "Specs",
      setup: ofSpecs,
      others,
      valuesOf: (id) => work.get(id) ?? {},
      pages: () => all,
      momentAt,
      today,
    });
    const sorts = [{ property: "toDo", down: true }];
    const sorted = { match: "all" as const, filters: [], sorts };
    const rows = rowsOf(specs, { setup: known, view: sorted, valuesOf, today });
    let given = 0;
    for (const { id } of rows) {
      const values = valuesOf(id);
      for (const each of ["share", "toDo", "late"]) if (values[each] !== undefined) given += 1;
    }
    return { took: performance.now() - start, given, first: valuesOf(rows[0]!.id) };
  };
  const { took: first, given, first: top } = measure();
  const { took } = measure();
  console.log(
    `15,000 Formulas over 25,000 Tasks: ${Math.round(first)} ms, then ${Math.round(took)} ms`,
  );
  expect(given).toBe(15_000);
  // Each has five Tasks, and none can have more than 8 hours.
  expect(top["toDo"]).toBeGreaterThan(20);
  expect(top["toDo"]).toBeLessThanOrEqual(40);
  expect(took).toBeLessThan(3000);
});
