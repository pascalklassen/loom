// Rows that wait for others over the wire: once one comes to end later, those that wait
// for it move on in the same act, whoever changes it, and one Undo brings all of them back.

import { firstDay, type Day, type Property, type StoredValue } from "@loom/contract";
import { addDays } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
  chat = await AgentChat.start(loom, projectId);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Jobs of a boat, each a day or some, where the Mast waits for the Hull and the Sails for the Mast. */
async function jobs({ moves = true } = {}) {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  const add = async (name: string, type: Property["type"], more: object = {}) =>
    (await client.database.addProperty({ databaseId, name, type, ...more })).property;
  const on = await add("On", "date");
  const by = await add("Waits for", "pages", { linksTo: databaseId });
  const status = await add("Status", "status");
  const make = async (title: string, day: string, waitsFor: string[] = []) => {
    const values: Record<string, StoredValue> = { [on.id]: day };
    if (waitsFor.length > 0) values[by.id] = waitsFor;
    return (await client.page.create({ ...place, parentId: databaseId, title, values })).id;
  };
  const hull = await make("Hull", "2026-12-14/2026-12-15");
  const mast = await make("Mast", "2026-12-16T09:00", [hull]);
  const sails = await make("Sails", "2026-12-17/2026-12-18", [mast]);
  const waits = { by: by.id, moves: moves ? { from: on.id, until: null } : null };
  const setting = await client.database.setWaits({ databaseId, waits });
  const window = await DatabaseWindow.open(loom, databaseId);
  const days = () => [hull, mast, sails].map((id) => window.values(id)[on.id]);
  const areNow = (...expected: string[]) => vi.waitFor(() => expect(days()).toEqual(expected));
  const give = (page: string, values: Record<string, StoredValue | null>) =>
    client.database.setValues({ rows: [{ page, values }] });
  return {
    databaseId,
    on,
    by,
    status,
    hull,
    mast,
    sails,
    waits,
    setting,
    window,
    areNow,
    give,
    add,
    make,
  };
}

const atFirst = ["2026-12-14/2026-12-15", "2026-12-16T09:00", "2026-12-17/2026-12-18"];

test("rows that wait move along in the same act, and go back with it", async () => {
  const { on, hull, mast, sails, areNow, give, window } = await jobs();
  await areNow(...atFirst);
  const later = await give(hull, { [on.id]: "2026-12-14/2026-12-17" });
  expect(later.along).toEqual([mast, sails]);
  await areNow("2026-12-14/2026-12-17", "2026-12-18T09:00", "2026-12-19/2026-12-20");
  // All of it came at once.
  expect(window.deltas.at(-1)!.rows).toHaveLength(3);
  await loom.client.database.takeBack({ changes: later.changes });
  await areNow(...atFirst);

  // Nothing comes earlier, and a row may be put on an earlier day by itself.
  expect((await give(hull, { [on.id]: "2026-12-10" })).along).toBeUndefined();
  expect((await give(mast, { [on.id]: "2026-12-09" })).along).toBeUndefined();
  await areNow("2026-12-10", "2026-12-09", "2026-12-17/2026-12-18");
});

test("rows that wait move along whoever gives the other one its day, and however", async () => {
  const { databaseId, on, by, hull, mast, sails, areNow, add, window } = await jobs();
  const { client } = loom;
  const moved = ["2026-12-20", "2026-12-21T09:00", "2026-12-22/2026-12-23"];
  const goesBack = async (changes: number[]) => {
    await client.database.takeBack({ changes });
    await areNow(...atFirst);
  };

  const pasted = await client.database.giveCells({
    databaseId,
    options: [],
    rows: [{ page: hull, values: { [on.id]: "2026-12-20" } }],
    added: [],
  });
  expect(pasted.along).toEqual([mast, sails]);
  await areNow(...moved);
  await goesBack(pasted.changes);

  // A value given by its name, which a rule of the Property goes by.
  const { id: propertyId } = await add("Size", "choice");
  const { option } = await client.database.addOption({ databaseId, propertyId, name: "Big" });
  const sets = [{ property: on.id, to: "2026-12-20" }];
  const rules = [{ becomes: option.id, sets }];
  await client.database.changeProperty({ databaseId, propertyId, rules });
  const big = { databaseId, propertyId, name: "Big", row: hull };
  const named = await client.database.addOption(big);
  expect(named.along).toEqual([mast, sails]);
  await areNow(...moved);
  await goesBack(named.changes);

  // A new row that gives one a link, and with it a day.
  const { id: blocks } = await add("Blocks", "pages", { mirrors: by.id });
  await client.database.changeProperty({
    databaseId,
    propertyId: on.id,
    todayWhen: { made: false, changed: [by.id] },
  });
  const place = { projectId, workspaceId: null, parentId: databaseId };
  await client.page.create({ ...place, title: "Keel", values: { [blocks]: [mast] } });
  await vi.waitFor(() => expect(window.values(sails)[on.id]).not.toBe(atFirst[2]));
  const [today, next] = [window.values(mast)[on.id], firstDay(window.values(sails)[on.id])];
  expect(next).toBe(addDays(today as Day, 1));
});

test("a row that starts from a Template moves those along that wait for it", async () => {
  const { databaseId, on, make, window } = await jobs();
  const { client } = loom;
  const place = { projectId, workspaceId: null, parentId: databaseId };
  const keel = (await client.page.create({ ...place, title: "Keel" })).id;
  const deck = await make("Deck", "2026-12-16", [keel]);
  const values = { [on.id]: "2026-12-20" };
  const template = await client.page.create({ ...place, title: "Job", template: true, values });
  const { changes } = await client.page.startFrom({ pageId: keel, template: template.id });
  await vi.waitFor(() => expect(window.values(deck)[on.id]).toBe("2026-12-21"));
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.values(deck)[on.id]).toBe("2026-12-16"));
});

test("a row that is done stays, and so do all where the person wants that", async () => {
  const { databaseId, on, status, by, hull, mast, areNow, give } = await jobs();
  const done = status.options!.find(({ part }) => part === "done")!.id;
  await give(mast, { [status.id]: done });
  await give(hull, { [on.id]: "2026-12-30" });
  await areNow("2026-12-30", "2026-12-16T09:00", "2026-12-17/2026-12-18");
  await give(mast, { [status.id]: null });

  await loom.client.database.setWaits({ databaseId, waits: { by: by.id, moves: null } });
  expect((await give(hull, { [on.id]: "2027-01-04" })).along).toBeUndefined();
  await areNow("2027-01-04", "2026-12-16T09:00", "2026-12-17/2026-12-18");
});

test("rows can only wait by what links within their Database, and move by its Dates", async () => {
  const { databaseId, on, by, add, setting, window } = await jobs();
  const { client } = loom;
  const elsewhere = await add("Also", "pages");
  const set = (waits: Parameters<typeof client.database.setWaits>[0]["waits"]) =>
    client.database.setWaits({ databaseId, waits });
  await expect(set({ by: elsewhere.id, moves: null })).rejects.toThrow("rows of the same Database");
  await expect(set({ by: by.id, moves: { from: by.id, until: null } })).rejects.toThrow("Dates");
  expect(window.setup!.waits).toEqual({ by: by.id, moves: { from: on.id, until: null } });
  await client.database.takeBack({ changes: setting.changes });
  await vi.waitFor(() => expect(window.setup!.waits).toBeUndefined());
});

test("a copy waits by its own Property", async () => {
  const { databaseId, by } = await jobs();
  const copy = await loom.client.page.duplicate({ pageId: databaseId });
  const { setup } = await DatabaseWindow.open(loom, copy.id);
  const own = setup!.properties.find(({ name }) => name === "Waits for")!;
  expect(own.id).not.toBe(by.id);
  expect(own.linksTo).toBe(copy.id);
  expect(setup!.waits).toMatchObject({ by: own.id });
});

test("Claude has rows wait, and hears which ones Loom moved", async () => {
  const { databaseId, hull, mast, sails, areNow } = await jobs({ moves: false });
  const read = await did(chat, "read", { page: databaseId });
  expect(read.text).toContain("a row waits for those it links to here");
  const change = (waits: object | null) => ({ database: databaseId, waits });
  expect(await refused(chat, "change_database", change({ by: "Waits for", ends: "On" }))).toContain(
    "`ends` only with `starts`",
  );
  const changed = await did(chat, "change_database", change({ by: "Waits for", starts: "On" }));
  expect(changed.text).toContain("Had rows that wait for others move along with them");
  expect((await did(chat, "read", { page: databaseId })).text).toContain(
    "Loom moves the row on to begin after it. It goes by On",
  );

  await did(chat, "read", { page: hull });
  const values = { On: "2026-12-14/2026-12-17" };
  const { text, pages } = await did(chat, "edit", { edits: [{ page: hull, values }] });
  expect(text).toContain("Loom moved 2 rows that wait for these to later days");
  expect(text).toContain(mast);
  expect(text).toContain(sails);
  expect(pages).toHaveLength(1);
  await areNow("2026-12-14/2026-12-17", "2026-12-18T09:00", "2026-12-19/2026-12-20");

  const gone = await did(chat, "change_database", {
    database: databaseId,
    change: [{ property: "Waits for", delete: true }],
  });
  expect(gone.text).toContain("Rows no longer wait for others, which they did by Waits for");
});
