import type { DatabaseSetup, Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { newSetup } from "./properties.ts";
import { nextDays } from "./repeats.ts";
import {
  inSprint,
  leftOver,
  linksToSprints,
  sprintDays,
  sprintRepeat,
  sprintsNow,
  type KnowsSprints,
} from "./sprints.ts";
import { rowsOf, testsOf, valuesOfNew } from "./views.ts";
import { workedOut, type PageLooked } from "./formulas.ts";

const today = "2026-12-15";
let last = 0;
const newId = () => `00000000-0000-4000-8000-${String((last += 1)).padStart(12, "0")}`;

const sprintsHome = newId();
const sprints = newSetup([{ name: "Days", type: "date" }], newId);
const days = sprints.properties[0]!;
const tasksHome = newId();
const tasks = newSetup(
  [
    { name: "Status", type: "status" },
    { name: "Sprint", type: "pages", linksTo: sprintsHome, single: true, sprints: days.id },
  ],
  newId,
);
const [status, sprint] = tasks.properties as [Property, Property];

describe("which sprint is the current one", () => {
  test("goes by its days, both ends in it", () => {
    const all = [
      { id: "next", days: "2026-12-29/2027-01-11" },
      { id: "far", days: "2027-01-12/2027-01-25" },
      { id: "now", days: "2026-12-15/2026-12-28" },
      { id: "old", days: "2026-11-17/2026-11-30" },
      { id: "last", days: "2026-12-01/2026-12-14" },
      { id: "no days", days: undefined },
    ];
    expect(sprintsNow(all, today)).toEqual({ last: "last", current: "now", next: "next" });
    expect(sprintsNow(all, "2026-12-28").current).toBe("now");
    expect(sprintsNow(all, "2027-02-01")).toEqual({
      last: "far",
      current: undefined,
      next: undefined,
    });
  });

  test("and where two overlap, by which one began later", () => {
    const both = [
      { id: "b", days: "2026-12-14/2026-12-27" },
      { id: "a", days: "2026-12-01/2026-12-20" },
    ];
    expect(sprintsNow(both, today).current).toBe("b");
  });
});

test("a sprint is whole weeks long, and the next one is there as it begins", () => {
  expect(sprintDays("2026-12-14", 2)).toEqual({ from: "2026-12-14", to: "2026-12-27" });
  const repeat = sprintRepeat("2026-12-14", 2, days.id);
  expect(nextDays(repeat, "2026-12-14", 2)).toEqual(["2027-01-11", "2027-01-25"]);
  expect(repeat.ahead).toBe(14);
});

const page = (id: string, parentId: string): PageLooked => ({
  id,
  parentId,
  title: id,
  createdAt: 0,
  updatedAt: 0,
});

/** The Tasks as they are looked at, with three sprints and what each Task holds. */
function looked(held: Record<string, RowValues>, setup: DatabaseSetup = tasks, isThere = true) {
  const inEach: Record<string, RowValues> = {
    last: { [days.id]: "2026-11-30/2026-12-13" },
    current: { [days.id]: "2026-12-14/2026-12-27" },
    next: { [days.id]: "2026-12-28/2027-01-10" },
  };
  const rows = Object.keys(held).map((id) => page(id, tasksHome));
  const worked = workedOut({
    id: tasksHome,
    name: "Tasks",
    setup,
    others: [{ id: sprintsHome, name: "Sprints", properties: sprints.properties }],
    valuesOf: (id) => held[id] ?? inEach[id] ?? {},
    isThere: () => isThere,
    pages: () => [...rows, ...Object.keys(inEach).map((id) => page(id, sprintsHome))],
    today,
    momentAt: () => "",
  });
  return { ...worked, rows };
}
const [toDo, , done] = status.options!.map(({ id }) => id) as [string, string, string];
const inOne = (id: string, state = toDo): RowValues => ({ [sprint.id]: [id], [status.id]: state });

describe("a View", () => {
  test("asks for the current sprint, the next one and the last one", () => {
    const { setup, valuesOf, rows } = looked({
      a: inOne("current"),
      b: inOne("next"),
      c: inOne("last"),
      d: { [status.id]: toDo },
    });
    const asked = (which: "current-sprint" | "next-sprint" | "last-sprint") => {
      const view = {
        match: "all" as const,
        sorts: [],
        filters: [{ property: sprint.id, test: which }],
      };
      return rowsOf(rows, { setup, view, valuesOf, today }).map(({ id }) => id);
    };
    expect(asked("current-sprint")).toEqual(["a"]);
    expect(asked("next-sprint")).toEqual(["b"]);
    expect(asked("last-sprint")).toEqual(["c"]);
  });

  test("puts a new Task in the sprint it asks for", () => {
    const { setup } = looked({});
    const filters = [{ property: sprint.id, test: "next-sprint" as const }];
    expect(valuesOfNew(setup, { match: "all", filters }, today)).toEqual({ [sprint.id]: ["next"] });
  });

  test("can ask it only of links to sprints", () => {
    expect(linksToSprints(sprint)).toBe(true);
    expect(testsOf(sprint, false)[0]).toBe("current-sprint");
    const { sprints: _by, ...plain } = sprint;
    expect(testsOf(plain, false)).toEqual(["empty", "filled"]);
  });

  test("waits until the sprints are there, and finds none once their Date is gone", () => {
    const waiting = looked({}, tasks, false);
    expect(waiting.waits(sprint.id)).toBe(true);
    const elsewhere = {
      ...tasks,
      properties: [status, { ...sprint, sprints: status.id }],
    };
    const { setup, waits } = looked({}, elsewhere);
    expect(waits(sprint.id)).toBe(false);
    expect((setup.properties[1] as Property & KnowsSprints).sprintsNow).toEqual({});
  });
});

describe("open Tasks that are left over", () => {
  test("go from the last sprint to the current one first", () => {
    const { setup, valuesOf, rows } = looked({
      a: inOne("last"),
      b: inOne("last", done),
      c: inOne("current"),
    });
    expect(leftOver(setup, rows, valuesOf)).toMatchObject({
      rows: [{ id: "a" }],
      from: "last",
      to: "current",
    });
  });

  test("and then from the current one to the next", () => {
    const { setup, valuesOf, rows } = looked({ b: inOne("last", done), c: inOne("current") });
    expect(leftOver(setup, rows, valuesOf)).toMatchObject({
      rows: [{ id: "c" }],
      from: "current",
      to: "next",
    });
  });

  test("and are none where all are done", () => {
    const { setup, valuesOf, rows } = looked({ b: inOne("current", done) });
    expect(leftOver(setup, rows, valuesOf)).toBeNull();
  });

  test("and keep what else they are in", () => {
    expect(inSprint(["last", "other"], "last", "current")).toEqual(["current", "other"]);
  });
});
