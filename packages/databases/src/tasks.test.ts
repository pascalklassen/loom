// When a Task is due, and in which order the open ones stand: a table of input and answer.

import type { Day, DatabaseSetup, ListedTask, OpenTasks, Property } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  dueDateOf,
  newProperty,
  newSetup,
  taskGroupOf,
  tasksInOrder,
  withTasksChanged,
} from "./index.ts";

let count = 0;
const newId = () => `00000000-0000-4000-8000-${String((count += 1)).padStart(12, "0")}`;

describe("the due date of a Database", () => {
  const setup = newSetup(
    [
      { name: "Due", type: "date" },
      { name: "Started", type: "date" },
      { name: "Size", type: "number" },
    ],
    newId,
    { dueDate: "due" },
  );
  const [due, started, size] = setup.properties as [Property, Property, Property];
  const marked = (dueDate: string | undefined, properties = setup.properties): DatabaseSetup => ({
    ...setup,
    properties,
    ...(dueDate === undefined ? {} : { dueDate }),
  });

  test("a new Database can come with one", () => {
    expect(dueDateOf(setup)).toEqual(due);
  });

  test.each([
    ["the one that is marked", marked(started.id), started],
    ["none without a mark", { ...setup, dueDate: undefined }, undefined],
    ["none while it is in the Trash", marked(due.id, [{ ...due, deleted: true }]), undefined],
    ["none while it is of another type", marked(size.id), undefined],
    ["none that isn't there", marked(newId()), undefined],
  ])("%s", (_, asked, answer) => {
    expect(dueDateOf(asked as DatabaseSetup)).toEqual(answer);
  });

  test("a new Property isn't one by itself", () => {
    const { properties } = newSetup([{ name: "Day", type: "date" }], newId);
    expect(dueDateOf({ properties })).toBeUndefined();
    expect(newProperty({ name: "Day", type: "date" }, 0, newId)).not.toHaveProperty("due");
  });
});

test.each<[Day | null, string]>([
  ["2025-12-28", "overdue"],
  ["2026-12-27", "overdue"],
  ["2026-12-28", "today"],
  ["2026-12-29", "next-7-days"],
  ["2027-01-04", "next-7-days"],
  ["2027-01-05", "later"],
  ["2028-02-29", "later"],
  [null, "none"],
])("on 28 December 2026 a Task due %s is in the group %s", (due, group) => {
  expect(taskGroupOf(due, "2026-12-28")).toBe(group);
});

const task = (
  name: string,
  due: Day | null,
  part: "todo" | "doing",
  ...place: [number, number]
) => ({ name, due, part, place });

test("they stand by date, then in progress before to do, then in the person's order", () => {
  const tasks = [
    task("no day, to do", null, "todo", 0, 1),
    task("no day, begun", null, "doing", 1, 9),
    task("second row", "2026-12-28", "todo", 0, 2),
    task("first row", "2026-12-28", "todo", 0, 1.5),
    task("begun, in the last Database", "2026-12-28", "doing", 1, 7),
    task("first row of the last Database", "2026-12-28", "todo", 1, -4),
    task("the day before", "2026-12-27", "todo", 1, 8),
  ];
  expect(tasksInOrder(tasks).map(({ name }) => name)).toEqual([
    "the day before",
    "begun, in the last Database",
    "first row",
    "second row",
    "first row of the last Database",
    "no day, begun",
    "no day, to do",
  ]);
});

test("a list follows what is told of it", () => {
  const [one, two, three] = [newId(), newId(), newId()];
  const databaseId = newId();
  const listed = (page: string, due: Day | null = null): ListedTask => ({
    page,
    databaseId,
    status: databaseId,
    due,
  });
  const list: OpenTasks = { statuses: [], tasks: [listed(one), listed(two)] };
  const next = withTasksChanged(list, {
    tasks: [listed(two, "2026-12-28"), listed(three)],
    gone: [one],
  });
  expect(next).toEqual({ statuses: [], tasks: [listed(two, "2026-12-28"), listed(three)] });
  const statuses = [{ databaseId, status: newProperty({ name: "S", type: "status" }, 0, newId) }];
  expect(withTasksChanged(next, { statuses, tasks: [], gone: [] })).toEqual({
    statuses,
    tasks: next.tasks,
  });
});
