// What Loom's own Templates make, as issue 96 and the answers it goes by say it: a Database
// that holds rows and shows them the way it is for. Today is Monday, 28 December 2026.

import type { DatabaseSetup, LoomTemplate, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  columnsOf,
  columnsFrom,
  dueDateOf,
  fromLooms,
  loomTemplates,
  loomTemplateNamed,
  optionsOf,
  propertiesOf,
  rowsOf,
  settled,
  statusOf,
  typeName,
  viewsOf,
} from "./index.ts";
import { untouched } from "./testing/untouched.ts";

let made = 0;
const newId = () => `9f000000-0000-4000-8000-${String((made += 1)).padStart(12, "0")}`;
const setupFrom = (template: LoomTemplate): DatabaseSetup => fromLooms(template, newId).setup;

const inWords = (setup: DatabaseSetup) =>
  propertiesOf(setup).map((property) => {
    const options = optionsOf(property).map(({ name }) => name);
    return `${property.name}: ${typeName(property.type)}${options.length > 0 ? ` (${options.join(", ")})` : ""}`;
  });
const idsIn = (setup: DatabaseSetup) =>
  JSON.stringify(setup).match(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g)!;
const idOf = (setup: DatabaseSetup, name: string) =>
  propertiesOf(setup).find((each) => each.name === name)!.id;
const optionId = (setup: DatabaseSetup, property: string, name: string) =>
  optionsOf(setup.properties.find((each) => each.name === property)!).find(
    (each) => each.name === name,
  )!.id;

/** The rows a View shows, by name, from top to bottom. */
function shownIn(setup: DatabaseSetup, view: string, rows: Record<string, RowValues>): string[] {
  const found = rowsOf(
    Object.keys(rows).map((id) => ({ id, title: id, ...untouched })),
    {
      setup,
      view: setup.views.find(({ name }) => name === view)!,
      valuesOf: (id) => rows[id]!,
      today: "2026-12-28",
    },
  );
  return found.map(({ id }) => id);
}

test.each([
  ["tasks", ["Status: Status (To do, In progress, Done)", "Due: Date"]],
  ["daily-notes", ["Day: Date"]],
  ["reading-list", ["Shelf: Choice (To read, Reading, Read)", "Author: Text", "Finished: Date"]],
] as const)("%s has these Properties", (template, properties) => {
  expect(inWords(setupFrom(template))).toEqual(properties);
});

test("only Tasks has a due date", () => {
  expect(dueDateOf(setupFrom("tasks"))?.name).toBe("Due");
  expect(setupFrom("daily-notes")).not.toHaveProperty("dueDate");
  expect(setupFrom("reading-list")).not.toHaveProperty("dueDate");
});

test.each([
  ["tasks", ["Board: board", "By due date: table"]],
  ["daily-notes", ["Newest first: table"]],
  ["reading-list", ["Shelves: board", "Every book: table"]],
] as const)("%s has these Views, the first one opens first", (template, views) => {
  const names = viewsOf(setupFrom(template)).map(({ name, layout }) => `${name}: ${layout}`);
  expect(names).toEqual(views);
});

test.each([
  ["tasks", ["To do", "In progress", "Done"]],
  ["reading-list", ["To read", "Reading", "Read"]],
] as const)("the board of %s has these columns", (template, columns) => {
  const setup = setupFrom(template);
  const { by } = columnsFrom(setup, viewsOf(setup)[0]!);
  const names = columnsOf([], { by: by!, valuesOf: () => ({}), withNone: false }).map(
    ({ option }) => option?.name,
  );
  expect(names).toEqual(columns);
});

describe("Tasks", () => {
  test("its rows are Tasks, and a new one is to do", () => {
    const setup = setupFrom("tasks");
    const status = statusOf(setup)!;
    expect(settled(status, null)).toBe(optionId(setup, "Status", "To do"));
  });

  test("by due date come the open ones, the earliest first and those without a date last", () => {
    const setup = setupFrom("tasks");
    const due = idOf(setup, "Due");
    const status = idOf(setup, "Status");
    const [todo, doing, done] = ["To do", "In progress", "Done"].map((name) =>
      optionId(setup, "Status", name),
    );
    const rows: Record<string, RowValues> = {
      someday: { [status]: todo! },
      late: { [status]: doing!, [due]: "2026-12-20" },
      finished: { [status]: done!, [due]: "2026-12-01" },
      soon: { [status]: todo!, [due]: "2026-12-30" },
    };
    expect(shownIn(setup, "By due date", rows)).toEqual(["late", "soon", "someday"]);
  });
});

test("Daily notes come with the newest first", () => {
  const setup = setupFrom("daily-notes");
  const day = idOf(setup, "Day");
  const rows = {
    monday: { [day]: "2026-12-21" },
    today: { [day]: "2026-12-28" },
    friday: { [day]: "2026-12-25" },
  };
  expect(shownIn(setup, "Newest first", rows)).toEqual(["today", "friday", "monday"]);
});

test("a Reading list has no Status, so an unread book is no Task", () => {
  expect(statusOf(setupFrom("reading-list"))).toBeUndefined();
});

test("two Databases from one Template share nothing", () => {
  for (const template of ["tasks", "daily-notes", "reading-list"] as const) {
    const first = new Set(idsIn(setupFrom(template)));
    expect(idsIn(setupFrom(template)).filter((id) => first.has(id))).toEqual([]);
  }
});

test.each([
  ["Tasks", "tasks"],
  [" daily  NOTES ", "daily-notes"],
  ["Reading list", "reading-list"],
  ["tasks 2", undefined],
  ["/pages/9f000000-0000-4000-8000-000000000001", undefined],
])("the Template called %j is %s", (name, template) => {
  expect(loomTemplateNamed(name)).toBe(template);
});

test("what one is called is what the Database is called", () => {
  const names = Object.values(loomTemplates).map(({ name }) => name());
  expect(names).toEqual(["Tasks", "Daily notes", "Reading list"]);
  expect(fromLooms("tasks", newId)).toMatchObject({ title: "Tasks", icon: "📋" });
});
