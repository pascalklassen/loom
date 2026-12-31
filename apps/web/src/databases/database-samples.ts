// Databases for the stories: what is set up in one and what its rows hold, by hand,
// put where the window keeps what the server told it.

import type {
  DatabaseListed,
  DatabaseSetup,
  DatabaseSnapshot,
  Option,
  Page,
  Property,
  PropertyType,
  RowValues,
  StatusPart,
  View,
  ViewSettings,
} from "@loom/contract";
import { newSetup, newView } from "@loom/databases";
import type { QueryClient } from "@tanstack/react-query";
import { samplePage } from "../pages/page-samples.ts";
import { databaseQuery, databasesQuery, todayQuery } from "./database-query.ts";

/** The stories' day, a Tuesday. */
export const storyDay = "2026-12-15";

/** An id that says of what it is: Page, Property, View or value, in the order of a story. */
export const idOf = (kind: "ba" | "0b" | "1e" | "0a", number: number) =>
  `${kind}000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

export const databasePage: Page = samplePage(idOf("ba", 9999), "Jobs in the garden", 10, {
  database: true,
});

export const property = (
  number: number,
  name: string,
  type: PropertyType,
  more: Partial<Property> = {},
): Property => ({
  id: idOf("0b", number),
  position: number,
  name,
  type,
  deleted: false,
  ...more,
});
/** A Property of each type, and more of them for a wide table. */
export const jobs = {
  who: property(1, "Who", "text"),
  hours: property(2, "Hours", "number"),
  done: property(3, "Done", "checkbox"),
  due: property(4, "Due", "date"),
  tools: property(5, "Tools to bring", "text"),
  cost: property(6, "Cost", "number"),
  weather: property(7, "Needs dry weather", "checkbox"),
  started: property(8, "Started", "date"),
  where: property(9, "Where", "text"),
};
export const eachType = [jobs.who, jobs.hours, jobs.done, jobs.due];
export const nine = Object.values(jobs);

/** Values of a Property by their names, a Status's with the part each counts under. */
export const options = (of: number, names: readonly (string | [string, StatusPart])[]) => ({
  options: names.map((each, position): Option => {
    const [name, part] = typeof each === "string" ? [each] : each;
    return {
      id: idOf("0a", of * 100 + position),
      position,
      name,
      ...(part ? { part } : {}),
      deleted: false,
    };
  }),
});
/** The types that are picked from a list, and what opens. */
export const picked = {
  size: property(11, "Size", "choice", options(11, ["Small", "Half a day", "A weekend"])),
  needs: property(
    12,
    "Needs",
    "tags",
    options(12, ["Ladder", "Dry weather", "Two people", "Van", "Gloves"]),
  ),
  state: property(
    13,
    "State",
    "status",
    options(13, [
      ["Not started", "todo"],
      ["Waiting for parts", "todo"],
      ["Under way", "doing"],
      ["Done", "done"],
      ["Given up", "done"],
    ]),
  ),
  plans: property(14, "Plans", "pages"),
  shop: property(15, "Shop", "web"),
};
export const eachPicked = Object.values(picked);

/** A Choice or Tags whose values have these colours, in their order. */
export const withColours = (
  of: Property,
  colours: readonly NonNullable<Option["colour"]>[],
): Property => ({
  ...of,
  options: of.options!.map((option, index) => ({ ...option, colour: colours[index] })),
});

/** One of a Property's values, by its name. */
export const optionIn = ({ options: all = [] }: Property, name: string): Option =>
  all.find((each) => each.name === name)!;

/** Pages a row can link to: two of the same Project, and one of another. */
export const plans = {
  beds: samplePage(idOf("ba", 9001), "Plan of the beds", 20, { icon: "🌱" }),
  budget: samplePage(idOf("ba", 9002), "What the garden may cost", 30),
  neighbours: samplePage(idOf("ba", 9003), "Letter to the neighbours", 40, { projectId: "docs" }),
};
/** Another Database, to limit links to. */
export const people = samplePage(idOf("ba", 9100), "People", 50, { database: true });
export const peopleRows = ["Kim", "Robin"].map((name, index) =>
  samplePage(idOf("ba", 9101 + index), name, index, { parentId: people.id }),
);

/** A View of a story: its name, and what it asks for and shows. Without `shown` that is all. */
export type SampleView = Pick<View, "name"> & Partial<ViewSettings>;

/** A setup of these Properties, all of them shown in its one table, or in Views like these. */
export const setupOf = (
  properties: readonly Property[],
  views: readonly SampleView[] = [{ name: "Table" }],
): DatabaseSetup => ({
  properties: [...properties],
  views: views.map((asked, position) => {
    // One in the Trash keeps its place, as on the server.
    const shown = properties.map(({ id }) => id);
    return newView({ shown, ...asked }, position, idOf("1e", position + 1));
  }),
});

type Given = [title: string, who?: string, hours?: number, done?: boolean, due?: string];
const given: Given[] = [
  ["Prune the apple trees", "Robin", 3.5, true, "2026-12-05"],
  ["Mend the fence", "Kim", 6, false, "2026-12-15"],
  ["Order seed potatoes", "Robin", 0.5, false, "2026-12-16"],
  ["Clean out the greenhouse, and wash the panes inside and out", "Kim and Robin", 4],
  ["Turn the compost", undefined, 1, true, "2026-12-13"],
  ["Sharpen the shears", "Kim", undefined, false, "2026-12-22"],
  ["Lay the new path", "Robin", 12, false, "2027-03-20"],
  ["Fix the water butt", "Kim", 2, false, "2026-12-14"],
  ["Plan the beds", "Robin", 1.5, false, "2027-01-05"],
  ["Sow broad beans"],
];
const wider: RowValues[] = [
  {
    [jobs.tools.id]: "Loppers, saw, ladder",
    [jobs.cost.id]: 0,
    [jobs.weather.id]: true,
    [jobs.started.id]: "2026-12-01",
    [jobs.where.id]: "Orchard",
  },
  {
    [jobs.tools.id]: "Hammer, nails, two spare boards and the long spirit level",
    [jobs.cost.id]: 48.9,
    [jobs.weather.id]: true,
    [jobs.where.id]: "Along the lane",
  },
  { [jobs.cost.id]: 23.5, [jobs.where.id]: "Beds 3 and 4" },
];

export interface SampleRow {
  page: Page;
  values: RowValues;
}

export const rowAt = (
  number: number,
  title: string,
  values: RowValues,
  database = databasePage,
): SampleRow => ({
  page: samplePage(idOf("ba", number), title, number, {
    parentId: database.id,
    position: number,
  }),
  values,
});

/** Ten rows, with a value of each type in most of them. */
export const tenRows: SampleRow[] = given.map(([title, who, hours, done, due], index) =>
  rowAt(index + 1, title, {
    ...(who ? { [jobs.who.id]: who } : {}),
    ...(hours === undefined ? {} : { [jobs.hours.id]: hours }),
    ...(done ? { [jobs.done.id]: true } : {}),
    ...(due ? { [jobs.due.id]: due } : {}),
    ...wider[index],
  }),
);

type Task = [size?: string, needs?: string[], state?: string, plans?: Page[], shop?: string];
const tasks: Task[] = [
  ["Half a day", ["Ladder", "Dry weather"], "Done", [plans.beds]],
  [
    "A weekend",
    ["Dry weather", "Two people", "Van"],
    "Under way",
    [plans.budget, plans.beds],
    "https://www.timber.example/boards/oak",
  ],
  ["Small", undefined, "Waiting for parts", undefined, "https://seeds.example"],
  ["Half a day", ["Gloves"]],
  ["Small", ["Gloves"], "Done"],
  [undefined, undefined, "Given up"],
  ["A weekend", ["Two people"], undefined, [plans.neighbours]],
];
/** The same ten as Tasks, with a value of each type that is picked or opened. */
export const tenTasks: SampleRow[] = tenRows.map(({ page }, index) => {
  const [size, needs, state = "Not started", linked, shop] = tasks[index] ?? [];
  return {
    page,
    values: {
      ...(size ? { [picked.size.id]: optionIn(picked.size, size).id } : {}),
      ...(needs ? { [picked.needs.id]: needs.map((name) => optionIn(picked.needs, name).id) } : {}),
      [picked.state.id]: optionIn(picked.state, state).id,
      ...(linked ? { [picked.plans.id]: linked.map(({ id }) => id) } : {}),
      ...(shop ? { [picked.shop.id]: shop } : {}),
    },
  };
});

/** The day a job was done, and the Button that sets it with the State. */
export const finished = property(31, "Finished", "date");
export const finish = property(32, "Finish", "button", {
  sets: [
    { property: picked.state.id, to: optionIn(picked.state, "Done").id },
    { property: finished.id, to: { today: true } },
  ],
});
/** The same ten as Tasks that a Button finishes: the first and the fifth are done. */
export const tenToFinish: SampleRow[] = tenRows.map(({ page, values }, index) => ({
  page,
  values: {
    ...values,
    [picked.state.id]: tenTasks[index]!.values[picked.state.id]!,
    ...([0, 4].includes(index) ? { [finished.id]: "2026-12-05" } : {}),
  },
}));

const templateAt = (
  number: number,
  title: string,
  icon: string | null,
  values: RowValues,
): SampleRow => {
  const { page } = rowAt(9200 + number, title, values);
  return { page: { ...page, icon, template: page.id }, values };
};
/** What jobs that come again start from. */
export const templates = {
  pruning: templateAt(1, "Prune a tree", "🌳", {
    [picked.size.id]: optionIn(picked.size, "Half a day").id,
    [picked.needs.id]: [optionIn(picked.needs, "Ladder").id],
    [jobs.who.id]: "Robin",
  }),
  repair: templateAt(2, "Repair something", null, {
    [picked.size.id]: optionIn(picked.size, "Small").id,
  }),
};

/** How long each takes, as it was written down before there was a Number for it. */
export const takes = property(16, "Takes", "text");
export const tenThatTake: SampleRow[] = tenRows.map(({ page, values }, index) => {
  const [who, long] = [
    values[jobs.who.id],
    ["3.5", "6", "0.5", "a morning", "1", "two hours", "12", "2", "1.5"][index],
  ];
  return {
    page,
    values: { ...(who ? { [jobs.who.id]: who } : {}), ...(long ? { [takes.id]: long } : {}) },
  };
});

const euros = { look: "euro" } as const;
const price = property(21, "Price", "number", euros);
const amount = property(22, "Amount", "number");
const from = property(23, "From", "choice", options(23, ["Nursery", "Builders' yard"]));
const total = property(24, "Total", "formula", {
  ...euros,
  formula: `{property:${price.id}}*{property:${amount.id}}`,
});
/** What there is to buy for the garden, and Formulas over it. */
export const buying = {
  price,
  amount,
  from,
  total,
  each: property(25, "For one", "formula", {
    ...euros,
    formula: `{property:${price.id}}/{property:${amount.id}}`,
  }),
  dear: property(26, "Dear", "formula", { formula: `{property:${total.id}}>30` }),
};
/** A day that is worked out: a week before a job is due. */
export const ready = property(29, "Ready by", "formula", {
  formula: `{property:${jobs.due.id}}-7`,
});
/** What reads the day it is: whether a job is late, and what to say of it. */
export const lateness = {
  overdue: property(27, "Overdue", "formula", {
    formula: `AND({property:${jobs.due.id}}<TODAY(),NOT({property:${jobs.done.id}}))`,
  }),
  sign: property(28, "Sign", "formula", {
    formula: `IF(AND({property:${jobs.due.id}}<TODAY(),NOT({property:${jobs.done.id}})),"⚠️ "&DAYS(TODAY(),{property:${jobs.due.id}})&" late","")`,
  }),
};
type Bought = [title: string, price?: number, amount?: number, from?: string];
const bought: Bought[] = [
  ["Seed potatoes", 4.5, 3, "Nursery"],
  ["Gate hinges", 6.9, 2, "Builders' yard"],
  // Nobody said how many yet.
  ["Water butt", 89],
  ["Garden twine", 3.2, 0, "Nursery"],
  ["Gravel", 42, 4, "Builders' yard"],
];
export const fiveToBuy: SampleRow[] = bought.map(([title, cost, many, where], index) =>
  rowAt(index + 1, title, {
    ...(cost === undefined ? {} : { [price.id]: cost }),
    ...(many === undefined ? {} : { [amount.id]: many }),
    ...(where ? { [from.id]: optionIn(from, where).id } : {}),
  }),
);

/** More than show at first. */
export const sixtyRows: SampleRow[] = Array.from({ length: 60 }, (_, index) =>
  rowAt(index + 1, `Bed ${index + 1}`, {
    [jobs.who.id]: index % 3 === 0 ? "Robin" : "Kim",
    [jobs.hours.id]: (index % 7) + 1,
  }),
);

/** Puts how a Database is set up in the list of them, as the server tells it. */
export function seedListed(
  queryClient: QueryClient,
  { id, title: name }: Pick<Page, "id" | "title">,
  { properties }: DatabaseSetup,
): void {
  queryClient.setQueryData<DatabaseListed[]>(databasesQuery.queryKey, (listed = []) => [
    ...listed.filter((each) => each.id !== id),
    { id, name, properties },
  ]);
}

/** Puts what the server tells of a Database where the window keeps it. */
export function seedDatabase(
  queryClient: QueryClient,
  pageId: string,
  setup: DatabaseSetup,
  rows: readonly SampleRow[] = [],
): void {
  queryClient.setQueryData<DatabaseSnapshot>(databaseQuery(pageId).queryKey, {
    setup,
    rows: rows.map(({ page, values }) => ({ page: page.id, values })),
  });
  seedListed(queryClient, { id: pageId, title: "" }, setup);
}

/** One that was just made. */
export const seedNewDatabase = (queryClient: QueryClient, pageId: string) =>
  seedDatabase(
    queryClient,
    pageId,
    newSetup([], () => crypto.randomUUID()),
  );

export const seedToday = (queryClient: QueryClient, day = storyDay) =>
  queryClient.setQueryData(todayQuery.queryKey, day);
