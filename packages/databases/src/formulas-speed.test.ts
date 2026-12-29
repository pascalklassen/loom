// How long a window needs to show 1,000 rows with 5 Formulas in a View that filters by
// one and sorts by another: all of it is worked out anew whenever the Database changes.
// The limit leaves room for a machine that is busy with other tests.

import type { Property, RowValues } from "@loom/contract";
import { expect, test } from "vitest";
import { newView, rowsOf, valueInWords, workedOut } from "./index.ts";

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
      valuesOf: (id) => held.get(id) ?? {},
      pages: () => pages,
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
