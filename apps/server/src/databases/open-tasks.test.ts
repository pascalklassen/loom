// When the list of open Tasks is read again, and when not: with many of them one look is
// slow. What it holds is in open-tasks-wire.test.ts.

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenTasks as OpenTaskList, OpenTasksDelta } from "@loom/contract";
import { newSetup, optionsOf } from "@loom/databases";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openStores, type Stores } from "../db/stores.ts";
import { Pages, type ChangedBy } from "../pages/pages.ts";
import { Databases } from "./databases.ts";
import { OpenTasks } from "./open-tasks.ts";

let dataDir: string;
let stores: Stores;
let tasks: OpenTasks;
let at: ReturnType<typeof garden>;
beforeEach(() => {
  vi.useFakeTimers();
  dataDir = mkdtempSync(join(tmpdir(), "loom-open-tasks-"));
  stores = openStores(dataDir);
  at = garden();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  tasks.close();
  stores.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** A Database with a Status, a due date and a Text, with one row. */
function garden() {
  const { db } = stores;
  const by: ChangedBy = { by: { kind: "person" }, client: null };
  const pages = new Pages({
    db,
    hasProject: () => true,
    workspace: () => undefined,
    now: () => 0,
  });
  const databases = new Databases({ db, pages, today: () => "2027-01-04" });
  tasks = new OpenTasks({ db, pages, today: () => "2027-01-04", changesWith: [] });
  const setup = newSetup(
    [
      { name: "Status", type: "status" },
      { name: "Due", type: "date" },
      { name: "Notes", type: "text" },
    ],
    randomUUID,
    { dueDate: "Due" },
  );
  const place = { projectId: "garden", workspaceId: null };
  const jobs = pages.create({ ...place, parentId: null, title: "Jobs", setup }, by);
  const row = pages.create({ ...place, parentId: jobs.id, title: "Mend the fence" }, by);
  const fill = (name: string, value: string) => {
    const { id } = setup.properties.find((each) => each.name === name)!;
    databases.setValues([{ page: row.id, values: { [id]: value } }], by);
  };
  const done = optionsOf(setup.properties[0]!).find(({ part }) => part === "done")!.id;
  return { row, fill, done };
}

/** Lets pass what a change waits for. */
const aWhile = () => vi.advanceTimersByTimeAsync(5000);

test("a change between the opening and the first look is in the list", async () => {
  const list = tasks.follow(undefined);
  at.fill("Due", "2027-01-05");
  await aWhile();
  const first = await list.next();
  await list.return();
  expect((first.value!.data as OpenTaskList).tasks).toMatchObject([
    { page: at.row.id, due: "2027-01-05" },
  ]);
});

/** A window that has the list open, and what it is told. */
async function open() {
  const events = tasks.follow(undefined);
  await events.next();
  const told: OpenTasksDelta[] = [];
  void (async () => {
    for await (const { type, data } of events) if (type === "delta") told.push(data);
  })();
  return told;
}

test("the list is read again for a Status or a Date, and for no other value", async () => {
  await open();
  const reads = vi.spyOn(stores.db, "all");
  /** Whether the list was read after this, by itself: a change is made at once. */
  const isRead = async (name: string, value: string) => {
    at.fill(name, value);
    reads.mockClear();
    await aWhile();
    return reads.mock.calls.length > 0;
  };
  expect(await isRead("Notes", "Ask Ada for nails")).toBe(false);
  expect(await isRead("Due", "2027-01-05")).toBe(true);
  expect(await isRead("Status", at.done)).toBe(true);
});

test("changes one right after another are told together, as the last of them left it", async () => {
  const told = await open();
  for (const day of ["2027-01-05", "2027-01-06", "2027-01-07"]) {
    at.fill("Due", day);
    await vi.advanceTimersByTimeAsync(10);
  }
  await aWhile();
  expect(told).toHaveLength(1);
  expect(told[0]!.tasks).toMatchObject([{ due: "2027-01-07" }]);
});

test("whoever goes on changing things doesn't keep the list from being told", async () => {
  const told = await open();
  for (let day = 10; day < 30; day += 1) {
    at.fill("Due", `2027-01-${day}`);
    await vi.advanceTimersByTimeAsync(50);
  }
  expect(told.length).toBeGreaterThan(2);
});
