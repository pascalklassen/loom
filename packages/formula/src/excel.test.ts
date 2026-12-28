// The 170 formulas from testing/excel-cases.ts: those a Database can hold, in
// Loom's form and with Excel's answer, and the others with the reason.

import { expect, test } from "vitest";
import { formulasOf, workOut, type DatabaseSetup, type PropertySetup } from "./index.ts";
import { D, different, notHeld, same } from "./testing/excel-cases.ts";
import { sourceOf, type Row } from "./testing/sample.ts";

const property = (id: string, name: string, type: PropertySetup["type"], more = {}) => ({
  id,
  name,
  type,
  ...more,
});
/** Every row links to the one Page of "All", which so reads whole columns. */
const inAll = (id: string) => property(id, "In", "pages", { linksTo: "all", single: true });
const values = (...names: string[]) => ({ values: names.map((name) => ({ id: name, name })) });
const databases: DatabaseSetup[] = [
  { id: "all", name: "All", properties: [] },
  {
    id: "fruit",
    name: "Fruit",
    properties: [
      inAll("fruit in"),
      property("qty", "Qty", "number"),
      property("city", "City", "text"),
      property("note", "Note", "text"),
    ],
  },
  { id: "mixed", name: "Mixed", properties: [inAll("mixed in"), property("f", "F", "number")] },
  { id: "blank", name: "Blank", properties: [inAll("blank in"), property("g", "G", "text")] },
  {
    id: "tasks",
    name: "Tasks",
    properties: [
      inAll("tasks in"),
      property("spec", "Spec", "pages", { linksTo: "specs", single: true }),
      property("status", "Status", "status", values("Open", "Done")),
      property("due", "Due date", "date"),
      property("price", "Price", "number"),
      property("amount", "Amount", "number"),
      property("cost", "Cost [EUR]", "number"),
    ],
  },
  {
    id: "specs",
    name: "Specs",
    properties: [property("priority", "Priority", "choice", values("High", "Low"))],
  },
  {
    id: "odd",
    name: "Odd",
    properties: [
      inAll("odd in"),
      property("o1", "Owner's #1", "number"),
      property("o2", "Größe (cm)", "number"),
      property("o3", "A,B", "number"),
      property("o4", "x:y", "number"),
    ],
  },
];

const fruit = (title: string, qty: number, city: string, note: string | null): Row => ({
  "fruit in": "all",
  title,
  qty,
  city,
  note,
});
const task = (
  spec: string,
  status: string,
  due: string | null,
  price: number,
  amount: number | null,
  cost: number,
): Row => ({
  "tasks in": "all",
  spec,
  status,
  due,
  price,
  amount,
  cost,
});
const rows: Record<string, Row> = {
  all: {},
  Apple: fruit("Apple", 10, "Berlin", "x"),
  apricot: fruit("apricot", 20, "Paris", null),
  Banana: fruit("Banana", 5, "Berlin", "y"),
  cherry: fruit("cherry", 8, "Rome", null),
  "Apple 2": fruit("Apple", 7, "Paris", "x"),
  F1: { "mixed in": "all", f: 1 },
  F2: { "mixed in": "all", f: null },
  F3: { "mixed in": "all", f: 3 },
  F4: { "mixed in": "all", f: "4" },
  F5: { "mixed in": "all", f: true },
  G1: { "blank in": "all", g: null },
  G2: { "blank in": "all", g: "" },
  G3: { "blank in": "all", g: null },
  T1: { title: "T1", ...task("Alpha", "Done", "2026-12-20", 10, 2, 1.5) },
  T2: { title: "T2", ...task("Alpha", "Open", "2026-12-30", 4, 3, 2) },
  T3: { title: "T3", ...task("Beta", "Done", "2026-12-10", 7, 1, 2.5) },
  T4: { title: "T4", ...task("Alpha", "Done", "2026-12-28", 2, 5, 3) },
  T5: { title: "T5", ...task("Beta", "Open", null, 3, null, 4) },
  Alpha: { title: "Alpha", priority: "High" },
  Beta: { title: "Beta", priority: "Low" },
  Gamma: { title: "Gamma", priority: "Low" },
  O1: { "odd in": "all", o1: 1, o2: 2, o3: 3, o4: 4 },
  O2: { "odd in": "all", o1: 10, o2: 20, o3: 30, o4: 40 },
};
/** Which Database a row is in, for the names its formula can use. */
const databaseOf = (row: string): string => {
  const link = Object.keys(rows[row]!).find((key) => key.endsWith(" in"));
  return link?.slice(0, -3) ?? (row === "all" ? "all" : "specs");
};

const formulas = formulasOf(databases);
const work = workOut(sourceOf(rows, "2026-12-27"));
/** What Loom gives, with a Date as the number Excel has for it when `asExcel`. */
function gives(loom: string, on: string | readonly string[] = "all", asExcel = false): unknown {
  if (typeof on !== "string") return on.map((row) => gives(loom, row, asExcel));
  const { formula, problem } = formulas.read(loom, { database: databaseOf(on) });
  if (!formula) return { refused: problem.message };
  const { value, error } = work(formula, on);
  if (error) return { error };
  if (!asExcel || formula.kind !== "date") return value;
  const [year, month, day] = (value as string).split("-").map(Number);
  return D(year!, month!, day!);
}

test.each(same)("$id the same as Excel: $excel", ({ loom, on, answer }) => {
  expect(gives(loom, on, true)).toEqual(answer);
});

test.each(different)("$id not as Excel, on purpose: $excel ($why)", (each) => {
  const { loom, on, answer, gives: wanted } = each;
  expect(gives(loom, on, true)).not.toEqual(answer);
  // Of a message only the beginning, which says what is wrong.
  const given = gives(loom, on) as { refused?: string } | null;
  const length = (wanted as { refused?: string } | null)?.refused?.length;
  expect(given?.refused ? { refused: given.refused.slice(0, length) } : given).toEqual(wanted);
});

test("all 170 are accounted for", () => {
  const groups = { b: 20, e: 15, r: 14, d: 19, l: 17, m: 18, t: 18, n: 3, x: 17, h: 30 };
  // h01 was never counted, as Excel doesn't take it.
  const wanted = Object.entries(groups).flatMap(([group, count]) =>
    Array.from({ length: count }, (_, index) => `${group}${String(index + 1).padStart(2, "0")}`),
  );
  const ids = [...same, ...different, ...notHeld].map(({ id }) => id);
  expect(ids.toSorted()).toEqual(wanted.filter((id) => id !== "h01").toSorted());
  expect(ids).toHaveLength(170);
  expect(notHeld.filter(({ why }) => !why)).toEqual([]);
  expect([same.length, different.length, notHeld.length]).toEqual([92, 24, 54]);
});
