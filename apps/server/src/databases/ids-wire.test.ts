// An ID over the wire: every row gets the next number, whoever makes it and wherever it comes
// from, keeps it, and no other row gets it again.

import type { StoredValue } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** A Database with these rows, made in this order, and then an ID. */
async function jobs(titles: string[], { withId = true } = {}) {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const database = await client.page.create({
    ...place,
    parentId: null,
    title: "Jobs",
    database: true,
  });
  const databaseId = database.id;
  const make = (title: string, more: Partial<Parameters<typeof client.page.create>[0]> = {}) =>
    client.page.create({ ...place, parentId: databaseId, title, ...more });
  const rows: string[] = [];
  for (const title of titles) rows.push((await make(title)).id);
  const add = async () => {
    const asked = { databaseId, name: "ID", type: "id" as const };
    return await client.database.addProperty(asked);
  };
  const added = withId ? await add() : undefined;
  const window = await DatabaseWindow.open(loom, databaseId);
  const isNow = (row: string, id: StoredValue | undefined) =>
    vi.waitFor(() => expect(window.holds({ id: row })["ID"]).toBe(id));
  return { databaseId, window, rows, make, add, id: added?.property.id ?? "", added, isNow };
}

test("rows that are there are counted by their age, and each new one has the next", async () => {
  const { rows, make, isNow, id, window } = await jobs(["Hull", "Mast", "Sails"]);
  // The newest stands on top; the oldest is the first all the same.
  for (const [index, row] of rows.entries()) await isNow(row, index + 1);
  const next = await make("Keel");
  await isNow(next.id, 4);
  // A Template is no row; one that starts from it is.
  const template = await make("Repair", { template: true });
  await isNow((await make("Rudder", { from: template.id })).id, 5);
  expect(window.values(template.id)).toEqual({});
  await expect(
    loom.client.database.setValues({ rows: [{ page: next.id, values: { [id]: 40 } }] }),
  ).rejects.toThrow("Loom gives each row its number");
  await expect(
    loom.client.database.setValues({ rows: [{ page: next.id, values: { [id]: null } }] }),
  ).rejects.toThrow("Loom gives each row its number");
  await expect(make("Oar", { values: { [id]: 41 } })).rejects.toThrow(
    "Loom gives each row its number",
  );
});

test("a number is never given twice, not even one of a row that is gone for good", async () => {
  const { client } = loom;
  const { rows, make, isNow, window } = await jobs(["Hull", "Mast"]);
  await client.page.remove({ pageId: rows[1]! });
  await client.trash.deleteForGood({ ids: [rows[1]!] });
  await isNow((await make("Keel")).id, 3);
  // One out of the Trash has its own.
  await client.page.remove({ pageId: rows[0]! });
  await make("Rudder");
  await client.trash.restore({ id: rows[0]! });
  await isNow(rows[0]!, 1);
  await isNow((await make("Oar")).id, 5);
  expect(window.holds({ id: rows[0]! })).toEqual({ ID: 1 });
});

test("a copy of a row gets the next number, and a copy of the Database keeps all of them", async () => {
  const { client } = loom;
  const { databaseId, rows, isNow, make } = await jobs(["Hull", "Mast"]);
  const copy = await client.page.duplicate({ pageId: rows[0]! });
  await isNow(copy.id, 3);
  const database = await client.page.duplicate({ pageId: databaseId });
  const second = await DatabaseWindow.open(loom, database.id);
  const all = (
    await client.page.create({
      projectId,
      workspaceId: null,
      parentId: database.id,
      title: "Keel",
    })
  ).id;
  await vi.waitFor(() => expect(second.holds({ id: all })["ID"]).toBe(4));
  // Each counts by itself.
  await isNow((await make("Rudder")).id, 4);
  const template = await client.page.saveAsTemplate({ pageId: rows[1]! });
  await isNow(template.id, undefined);
});

test("a row that moves to another Database is counted there, and back here has its own", async () => {
  const { client } = loom;
  const from = await jobs(["Hull", "Mast"]);
  const to = await jobs(["Paint"]);
  const [, mast] = from.rows;
  const moved = await client.page.move({
    pageId: mast!,
    to: { in: { projectId, workspaceId: null, parentId: to.databaseId } },
  });
  // Nothing of it was left behind that anyone would miss.
  expect(moved).not.toMatchObject({ left: ["ID"] });
  await to.isNow(mast!, 2);
  await client.page.move({
    pageId: mast!,
    to: { in: { projectId, workspaceId: null, parentId: from.databaseId } },
  });
  await from.isNow(mast!, 2);
  await to.isNow((await to.make("Oil")).id, 3);
});

test("Undo takes the ID away and brings it back as it was", async () => {
  const { client } = loom;
  const { rows, added, databaseId, isNow, id, make, window } = await jobs(["Hull", "Mast"]);
  const undone = await client.database.takeBack({ changes: added!.changes });
  await vi.waitFor(() => expect(window.names).toEqual([]));
  await client.database.takeBack({ changes: undone.changes });
  await isNow(rows[1]!, 2);
  expect(window.names).toEqual(["ID"]);
  // Out of the Trash as well, where the rows made meanwhile get theirs.
  await client.database.removeProperty({ databaseId, propertyId: id });
  const keel = await make("Keel");
  await client.trash.restore({ id });
  await isNow(rows[1]!, 2);
  await isNow(keel.id, 3);
});

test("it can have a prefix, which only an ID has, and stays an ID", async () => {
  const { client } = loom;
  const { databaseId, id, window } = await jobs(["Hull"]);
  const prefixNow = () => window.setup!.properties.find((each) => each.id === id)!.prefix;
  const { changes } = await client.database.changeProperty({
    databaseId,
    propertyId: id,
    prefix: " JOB- ",
  });
  await vi.waitFor(() => expect(prefixNow()).toBe("JOB"));
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(prefixNow()).toBeUndefined());
  const { property } = await client.database.addProperty({
    databaseId,
    name: "Hours",
    type: "number",
  });
  await expect(
    client.database.changeProperty({ databaseId, propertyId: property.id, prefix: "A" }),
  ).rejects.toThrow("Only an ID has a prefix");
  await expect(
    client.database.changeType({ databaseId, propertyId: property.id, type: "id" }),
  ).rejects.toThrow("An ID can't become another type");
});

test("the rows of a file are counted in its order", async () => {
  const { client } = loom;
  const { databaseId, window } = await jobs([]);
  await client.database.import({
    into: { databaseId },
    columns: [],
    rows: ["Hull", "Mast", "Keel"].map((title) => ({ title, values: [] })),
  });
  await vi.waitFor(() => {
    const rows = window.deltas.flatMap(({ rows: told = [] }) => told);
    expect(rows.flatMap(({ values }) => Object.values(values))).toEqual([1, 2, 3]);
  });
});
