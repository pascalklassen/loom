// How long it takes: 15,000 Formulas over 25,000 Tasks, as in the trial of
// https://github.com/pascalklassen/loom/issues/36, where it took 37 ms. The limit
// here leaves room for a machine that is busy with other tests.

import { expect, test } from "vitest";
import { formulasOf, workOut, type Source } from "./index.ts";
import { databases } from "./testing/sample.ts";

const specs = Array.from({ length: 5000 }, (_, index) => `spec${index}`);
interface Task {
  spec: string[];
  values: Record<string, number | string | boolean | null>;
}
const tasks = new Map<string, Task>();
const ofSpec = new Map<string, string[]>(specs.map((id) => [id, []]));
for (let index = 0; index < 25_000; index += 1) {
  const spec = specs[(index * 7919) % specs.length]!;
  const values = {
    status: index % 3 === 0 ? "done" : "open",
    price: index % 11 === 0 ? null : index % 100,
    amount: 1 + (index % 5),
    due: `2026-12-${String(1 + (index % 28)).padStart(2, "0")}`,
    paid: index % 2 === 0,
  };
  tasks.set(`task${index}`, { spec: [spec], values });
  ofSpec.get(spec)!.push(`task${index}`);
}
const source: Source = {
  today: "2026-12-15",
  title: (page) => page,
  value: (page, property) => {
    const task = tasks.get(page);
    return property === "spec" ? task?.spec : task?.values[property];
  },
  linksTo: (page) => ofSpec.get(page) ?? [],
  rows: () => [...tasks.keys()],
};

const lines = [
  'COUNTIF([Tasks].[Status],"Done")/COUNTA([Tasks])',
  "SUM([Tasks].[Total])",
  'SUM(FILTER([Tasks].[Price],([Tasks].[Due date]<TODAY())*([Tasks].[Status]<>"Done")))',
];

test("15,000 Formulas over 25,000 Tasks", () => {
  const start = performance.now();
  const formulas = formulasOf(databases);
  const work = workOut(source);
  let filled = 0;
  for (const line of lines) {
    const { formula } = formulas.read(line, { database: "specs" });
    for (const spec of specs) if (work(formula!, spec).value !== null) filled += 1;
  }
  const took = performance.now() - start;
  console.log(`15,000 Formulas over 25,000 Tasks: ${took.toFixed(0)} ms`);
  expect(filled).toBe(15_000);
  expect(took).toBeLessThan(1500);
});

test("every one of 25,000 Tasks, for each of 5,000 rows where that is the same and of 100 where it isn't", () => {
  const start = performance.now();
  const formulas = formulasOf(databases);
  const work = workOut(source);
  const read = (line: string) => formulas.read(line, { database: "specs" }).formula!;
  const same = read('SUMIF(ALL([Tasks]).[Status],"Done",ALL([Tasks]).[Total])+1');
  for (const spec of specs) expect(work(same, spec).value).toBe(work(same, specs[0]!).value);
  const own = read("SUM(FILTER(ALL([Tasks]).[Price],ALL([Tasks]).[Spec].[Title]=[Title]))");
  for (const spec of specs.slice(0, 100)) expect(work(own, spec).value).toBeTypeOf("number");
  const took = performance.now() - start;
  console.log(`Every Task: ${took.toFixed(0)} ms`);
  expect(took).toBeLessThan(3000);
});

test("a line is read as fast as one types", () => {
  const formulas = formulasOf(databases);
  formulas.read(lines[2]!, { database: "specs" });
  const start = performance.now();
  for (let count = 0; count < 200; count += 1) formulas.read(lines[2]!, { database: "specs" });
  const each = (performance.now() - start) / 200;
  console.log(`Reading a line: ${each.toFixed(2)} ms`);
  expect(each).toBeLessThan(10);
});
