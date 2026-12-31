// Sprints over the wire: one act gives a Database of Tasks another one with a row for each
// sprint, Loom makes the next one by itself, and Claude is told which one is the current.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pageTitle, rowsIn, type Day, type Page } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
async function start(day: Day) {
  const clock = new Date(`${day}T08:00:00`);
  server = await spawnServer(["--agent", "fake"], { dataDir, clock });
  loom = await connectClient(server);
}
async function quit() {
  loom.close();
  await server.stop();
}
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-sprints-"));
  await start("2027-01-13");
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterEach(async () => {
  await quit();
  rmSync(dataDir, { recursive: true, force: true });
});

const pages = async (): Promise<Page[]> => {
  const list: AsyncIterable<{ type: string; data: unknown }> = await loom.client.page.list();
  for await (const event of list) if (event.type === "snapshot") return event.data as Page[];
  throw new Error("The stream ended");
};
/** Without the year, which is said only where it isn't the one that the test runs in. */
const titles = async (home: Page) =>
  rowsIn(await pages(), home)
    .map((row) =>
      pageTitle(row)
        .replaceAll(/\s2027/g, "")
        .replaceAll(/\s/g, " "),
    )
    .toSorted();

async function tasks({ withStatus = true } = {}) {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const page = await client.page.create({
    ...place,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  const databaseId = page.id;
  if (withStatus) await client.database.addProperty({ databaseId, name: "Status", type: "status" });
  const make = async (title: string) =>
    (await client.page.create({ ...place, parentId: databaseId, title })).id;
  return { page, databaseId, make };
}

test("a Database of Tasks gets sprints in one act, and loses them with one Undo", async () => {
  const { client } = loom;
  const { databaseId } = await tasks();
  const before = await pages();
  const added = await client.database.addSprints({ databaseId, weeks: 2, from: "2027-01-11" });
  const { sprints } = added;
  expect(await titles(sprints)).toEqual(["Sprint 11 Jan to 24 Jan", "Sprint 25 Jan to 7 Feb"]);
  const { setup } = await DatabaseWindow.open(loom, databaseId);
  const property = setup!.properties.find(({ name }) => name === "Sprint")!;
  expect(property).toMatchObject({ type: "pages", linksTo: sprints.id, single: true });
  expect(setup!.views.find(({ id }) => id === added.view)).toMatchObject({
    name: "Current sprint",
    layout: "board",
    filters: [{ property: property.id, test: "current-sprint" }],
  });
  await expect(
    client.database.addSprints({ databaseId, weeks: 2, from: "2027-01-11" }),
  ).rejects.toThrow("already says in which sprint a Task is");

  await client.database.takeBack({ changes: added.changes, withPages: true });
  expect(await pages()).toHaveLength(before.length);
  const now = await DatabaseWindow.open(loom, databaseId);
  expect(now.names).toEqual(["Status"]);
  expect(now.setup!.views).toHaveLength(1);
});

test("Loom adds a sprint as the one before it begins", async () => {
  const { databaseId } = await tasks();
  const asked = { databaseId, weeks: 1, from: "2027-01-11" };
  const { sprints } = await loom.client.database.addSprints(asked);
  await quit();
  await start("2027-01-18");
  await vi.waitFor(async () =>
    expect(await titles(sprints)).toEqual([
      "Sprint 11 Jan to 17 Jan",
      "Sprint 18 Jan to 24 Jan",
      "Sprint 25 Jan to 31 Jan",
    ]),
  );
});

test("only Tasks have sprints, and only a Date of theirs says when they are", async () => {
  const { client } = loom;
  const plain = await tasks({ withStatus: false });
  await expect(
    client.database.addSprints({ databaseId: plain.databaseId, weeks: 2, from: "2027-01-11" }),
  ).rejects.toThrow("Only a Database with a Status");

  const { databaseId } = await tasks();
  const asked = { databaseId, weeks: 2, from: "2027-01-11" };
  const { sprints } = await client.database.addSprints(asked);
  const window = await DatabaseWindow.open(loom, databaseId);
  const { id: propertyId } = window.setup!.properties.find(({ name }) => name === "Sprint")!;
  const own = await client.database.addProperty({ databaseId, name: "Due", type: "date" });
  await expect(
    client.database.changeProperty({ databaseId, propertyId, sprints: own.property.id }),
  ).rejects.toThrow("Only a Date of the Database it links to");
  // What it links to next has no such Date.
  const sprintOf = () => window.setup!.properties.find(({ id }) => id === propertyId)!;
  const { changes } = await client.database.changeProperty({
    databaseId,
    propertyId,
    linksTo: plain.databaseId,
  });
  await vi.waitFor(() => expect(sprintOf().sprints).toBeUndefined());
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(sprintOf()).toMatchObject({ linksTo: sprints.id }));
  expect(sprintOf().sprints).toBeDefined();
});

test("a copy of the Tasks goes on with the same sprints", async () => {
  const { databaseId } = await tasks();
  const { client } = loom;
  const { sprints } = await client.database.addSprints({
    databaseId,
    weeks: 2,
    from: "2027-01-11",
  });
  const copy = await client.page.duplicate({ pageId: databaseId });
  const { setup } = await DatabaseWindow.open(loom, copy.id);
  const property = setup!.properties.find(({ name }) => name === "Sprint")!;
  expect(property.linksTo).toBe(sprints.id);
  expect(property.sprints).toBeDefined();
});

test("Claude has links count as sprints, and reads which one is the current one", async () => {
  const { databaseId, make } = await tasks();
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", {
    pages: [
      {
        title: "Rounds",
        database: {
          properties: [
            { name: "When", type: "date" },
            { name: "Goal", type: "text" },
          ],
        },
      },
    ],
  });
  const rounds = made.pages![0]!.id;
  await did(chat, "create", {
    pages: [
      { title: "Round 1", in: rounds, values: { When: "2027-01-01/2027-01-10" } },
      { title: "Round 2", in: rounds, values: { When: "2027-01-11/2027-01-24" } },
    ],
  });
  await did(chat, "read", { page: databaseId });
  const add = (sprintsBy: string) => ({
    database: databaseId,
    add: [{ name: "Round", type: "pages", linksTo: rounds, single: true, sprintsBy }],
    views: [{ name: "Now", filters: [{ property: "Round", test: "current-sprint" }] }],
  });
  expect(await refused(chat, "change_database", add("Goal"))).toContain(
    "Only a Date there can say when its sprints are",
  );
  await did(chat, "change_database", add("When"));
  const task = await make("Paint the hull");
  const other = await make("Mend the sail");
  const list = rowsIn(await pages(), { id: rounds } as Page);
  const linkTo = (title: string) => `/pages/${list.find((each) => each.title === title)!.id}`;
  await did(chat, "read", { page: databaseId });
  await did(chat, "edit", {
    edits: [
      { page: task, values: { Round: [linkTo("Round 2")] } },
      { page: other, values: { Round: [linkTo("Round 1")] } },
    ],
  });
  const read = await did(chat, "read", { page: databaseId });
  expect.soft(read.text).toContain("these are sprints, the last one is [Round 1]");
  expect.soft(read.text).toContain("the current one is [Round 2]");
  const no = await did(chat, "change_database", {
    database: databaseId,
    change: [{ property: "Round", sprintsBy: null }],
  });
  expect(no.text).toContain("What Round links to are no sprints anymore");
});
