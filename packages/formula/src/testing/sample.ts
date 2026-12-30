// Three Databases to try lines on, and the answers a server would give about
// their rows. Tasks link to the Spec they are for and to the Tasks they wait for.

import {
  formulasOf,
  workOut,
  type DatabaseSetup,
  type Source,
  type StoredValue,
} from "../index.ts";

const choice = (...names: string[]) => names.map((name) => ({ id: name.toLowerCase(), name }));

export const databases: DatabaseSetup[] = [
  {
    id: "tasks",
    name: "Tasks",
    properties: [
      { id: "price", name: "Price", type: "number" },
      { id: "amount", name: "Amount", type: "number" },
      { id: "note", name: "Note", type: "text" },
      { id: "due", name: "Due date", type: "date" },
      { id: "begin", name: "Begin", type: "date" },
      { id: "paid", name: "Paid", type: "checkbox" },
      { id: "site", name: "Site", type: "web" },
      { id: "status", name: "Status", type: "status", values: choice("Open", "Doing", "Done") },
      { id: "size", name: "Size", type: "choice", values: choice("Small", "Big") },
      { id: "tags", name: "Tags", type: "tags", values: choice("urgent", "home", "work") },
      { id: "spec", name: "Spec", type: "pages", linksTo: "specs", single: true },
      { id: "waits", name: "Waits for", type: "pages", linksTo: "tasks" },
      { id: "about", name: "About", type: "pages" },
      {
        id: "total",
        name: "Total",
        type: "formula",
        formula: "{property:price}*{property:amount}",
      },
    ],
  },
  {
    id: "specs",
    name: "Specs",
    properties: [
      { id: "area", name: "Area", type: "choice", values: choice("App", "Server") },
      { id: "until", name: "Due date", type: "date" },
      { id: "budget", name: "Budget", type: "number" },
      { id: "main", name: "Main Task", type: "pages", linksTo: "tasks", single: true },
      {
        id: "open",
        name: "Open Tasks",
        type: "formula",
        formula: "FILTER({linked:spec},{linked:spec}.{property:status}<>{value:status:done})",
      },
    ],
  },
  {
    id: "odd",
    name: "Odd",
    properties: [
      { id: "o1", name: "Owner's #1", type: "number" },
      { id: "o2", name: "Größe (cm)", type: "number" },
      { id: "o3", name: "Cost [EUR]", type: "number" },
      { id: "o4", name: 'Say "hi"', type: "text" },
      { id: "o5", name: "a.b, c:d {e}", type: "number" },
      { id: "o6", name: "'", type: "number" },
      { id: "o7", name: "end'", type: "number" },
      { id: "o8", name: "]['#@", type: "number" },
      { id: "__proto__", name: "constructor", type: "number" },
      {
        id: "o9",
        name: "Kind",
        type: "choice",
        values: [
          { id: "k:1}", name: 'the "best"' },
          { id: "k2", name: "<5" },
          { id: "__proto__", name: "__proto__" },
        ],
      },
    ],
  },
];

export interface Row {
  title?: string;
  [property: string]: StoredValue | undefined;
}

/** Rows by their Page's id; what links in is read off the rows. */
export function sourceOf(rows: Record<string, Row>, today = "2026-12-28"): Source {
  const pages = new Map(
    Object.entries(rows).map(([id, row]) => [id, new Map(Object.entries(row))]),
  );
  return {
    today,
    title: (page) => (pages.get(page)?.get("title") as string | undefined) ?? null,
    value: (page, property) => pages.get(page)?.get(property) ?? null,
    linksTo: (page, property) =>
      [...pages].flatMap(([id, row]) => {
        const links = row.get(property);
        const held = Array.isArray(links) ? links.includes(page) : links === page;
        return held ? [id] : [];
      }),
    // A row is one of the Database whose Properties it fills in.
    rows: (database) => {
      const own = databases.find(({ id }) => id === database)?.properties ?? [];
      return [...pages].flatMap(([id, row]) => (own.some((each) => row.has(each.id)) ? [id] : []));
    },
  };
}

export const rows: Record<string, Row> = {
  t1: {
    title: "T1",
    price: 10,
    amount: 2,
    note: "Hello",
    due: "2026-12-20",
    begin: "2026-12-01",
    paid: true,
    site: "https://loom.dev",
    status: "done",
    size: "small",
    tags: ["urgent", "home"],
    spec: ["alpha"],
  },
  t2: {
    title: "T2",
    price: 4,
    amount: 3,
    due: "2026-12-30",
    status: "open",
    spec: ["alpha"],
    waits: ["t1", "t4"],
  },
  t3: { title: "T3", price: 7, amount: 1, due: "2026-12-10", status: "done", spec: ["beta"] },
  t4: {
    title: "T4",
    price: 2,
    amount: 5,
    due: "2026-12-28",
    status: "done",
    spec: ["alpha"],
    about: ["alpha", "t1"],
  },
  t5: { title: "T5", price: 3, status: "open", spec: ["beta"] },
  empty: {},
  alpha: { title: "Alpha", area: "app", until: "2027-01-10", budget: 100, main: ["t2"] },
  beta: { title: "Beta", until: "2027-02-01" },
  gamma: { title: "Gamma" },
};

/** Works lines out for a Page of that Database, or says what is wrong with one. */
export function giving(database: string, source: Source = sourceOf(rows), setup = databases) {
  const formulas = formulasOf(setup);
  const work = workOut(source);
  const first = { tasks: "t1", specs: "alpha" }[database] ?? "";
  const whole = (line: string, page = first) => {
    const { formula, problem } = formulas.read(line, { database });
    if (!formula) throw new Error(`${line}: ${problem.message}`);
    return work(formula, page);
  };
  const value = (line: string, page?: string) => {
    const { value: found, error } = whole(line, page);
    return error ?? found;
  };
  return Object.assign(value, { whole });
}
