// Buttons over the wire: a press sets values in its row by the server's clock, in one act,
// and what a Button sets follows what becomes of the Properties it names. What Claude does
// with them is in src/tools/buttons-wire.test.ts.

import type { ButtonSet, Page, PropertyType, StoredValue } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let clock = new Date(2026, 6, 15, 9).getTime();
beforeAll(async () => {
  server = await spawnServer([], { clock: new Date(clock) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const today = { today: true } as const;

/** A Database of plants with a Status, a Date and a Button that sets both. */
async function plants() {
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  const { id: databaseId } = await client.page.create({
    ...place,
    parentId: null,
    title: "Plants",
    database: true,
  });
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const status = await add("Status", "status");
  const last = await add("Last", "date");
  const option = (name: string) => status.options!.find((each) => each.name === name)!.id;
  const { property: water } = await client.database.addProperty({
    databaseId,
    name: "Watered",
    type: "button",
    sets: [
      { property: status.id, to: option("Done") },
      { property: last.id, to: today },
    ],
  });
  const row = await client.page.create({ ...place, parentId: databaseId, title: "Fern" });
  const window = await DatabaseWindow.open(loom, databaseId);
  const set = (sets: ButtonSet[], propertyId = water.id) =>
    client.database.changeProperty({ databaseId, propertyId, sets });
  return {
    databaseId,
    window,
    ids: { status: status.id, last: last.id, water: water.id },
    option,
    row,
    add,
    set,
    press: (page: Page = row, propertyId = water.id) =>
      client.database.press({ page: page.id, propertyId }),
    fill: (values: Record<string, StoredValue | null>) =>
      client.database.setValues({ rows: [{ page: row.id, values }] }),
    sets: () => window.setup!.properties.find(({ id }) => id === water.id)!.sets,
  };
}

test("a press sets all of it in one act by Loom's own clock, and Undo takes all of it back", async () => {
  const { window, ids, option, row, press } = await plants();
  const { values, changes } = await press();
  expect(values).toEqual({ [ids.status]: option("Done"), [ids.last]: "2026-07-15" });
  await vi.waitFor(() => expect(window.values(row.id)).toEqual(values));
  // One delta: nobody sees half of it.
  expect(window.deltas.at(-1)!.rows).toEqual([{ page: row.id, values }]);
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.values(row.id)).toEqual({ [ids.status]: option("To do") }));
});

test("a row that holds all of it stays as it is, also on another day", async () => {
  const { ids, press, fill } = await plants();
  await press();
  await server.setClock(new Date((clock += 24 * 60 * 60_000)));
  expect(await press()).toEqual({ changes: [], values: {} });
  // Something else is missing, so it counts as pressed anew.
  await fill({ [ids.last]: null });
  expect((await press()).values).toEqual({ [ids.last]: "2026-07-16" });
});

test("one that counts goes on from what the row holds, by Loom's own clock", async () => {
  const { ids, add, set, press, fill } = await plants();
  const { id: times } = await add("Times", "number");
  await set([
    { property: ids.last, to: { today: true, plus: 1 } },
    { property: times, to: { add: 1 } },
  ]);
  const next = new Date(clock + 24 * 60 * 60_000).toISOString().slice(0, 10);
  expect((await press()).values).toEqual({ [ids.last]: next, [times]: 1 });
  expect((await press()).values).toEqual({ [times]: 2 });
  await fill({ [ids.last]: "2026-01-01T14:30" });
  expect((await press()).values).toEqual({ [ids.last]: `${next}T14:30`, [times]: 3 });
  await expect(set([{ property: ids.last, to: { add: 1 } }])).rejects.toThrow("can't hold that");
});

test("what was deleted is skipped, and counts again once it is back", async () => {
  const { databaseId, ids, option, press, set } = await plants();
  const { client } = loom;
  await client.database.removeProperty({ databaseId, propertyId: ids.last });
  expect((await press()).values).toEqual({ [ids.status]: option("Done") });
  await set([{ property: ids.last, to: today }]);
  await expect(press()).rejects.toThrow("All that it set was deleted.");
  await client.trash.restore({ id: ids.last });
  expect(Object.keys((await press()).values)).toEqual([ids.last]);
  await set([]);
  await expect(press()).rejects.toThrow("It sets nothing yet.");
});

test("only what a Property can hold can be set, and only a Button is pressed", async () => {
  const { databaseId, ids, set, press, window, add } = await plants();
  const amount = await add("Amount", "number");
  const { client } = loom;
  await expect(set([{ property: amount.id, to: "three" }])).rejects.toThrow(
    "Amount can't hold that.",
  );
  await expect(set([{ property: ids.water, to: true }])).rejects.toThrow("A Button can't set");
  await expect(set([{ property: ids.status, to: null }])).rejects.toThrow("always has a value");
  await expect(set([{ property: ids.last, to: today }], ids.last)).rejects.toThrow(
    "Only a Button sets values.",
  );
  await expect(press(undefined, ids.last)).rejects.toThrow("Only a Button is pressed.");
  // It holds nothing itself, nor is asked for anything.
  const view = window.setup!.views[0]!;
  await expect(
    client.database.changeView({
      databaseId,
      viewId: view.id,
      sorts: [{ property: ids.water, down: false }],
    }),
  ).rejects.toThrow("Rows can't be sorted by Watered, which is a Button.");
  const change = (propertyId: string, type: PropertyType) =>
    client.database.changeType({ databaseId, propertyId, type, emptying: 0 });
  await expect(change(ids.water, "text")).rejects.toThrow("A Button can't become another type");
  await expect(change(amount.id, "button")).rejects.toThrow("A Button can't become another type");
});

test("it follows a Property to another type, and back with the Undo", async () => {
  const { databaseId, set, add, sets, press, row, window } = await plants();
  const amount = await add("Amount", "number");
  await set([{ property: amount.id, to: 3 }]);
  const { changes } = await loom.client.database.changeType({
    databaseId,
    propertyId: amount.id,
    type: "text",
    emptying: 0,
  });
  await vi.waitFor(() => expect(sets()).toEqual([{ property: amount.id, to: "3" }]));
  await press();
  await vi.waitFor(() => expect(window.values(row.id)).toMatchObject({ [amount.id]: "3" }));
  await loom.client.database.takeBack({ changes });
  await vi.waitFor(() => expect(sets()).toEqual([{ property: amount.id, to: 3 }]));
});

test("the history says that it sets something else, and an old Version brings back what it set", async () => {
  const { databaseId, ids, set, sets } = await plants();
  const { client } = loom;
  const before = sets()!;
  const versions = () => client.page.versions({ pageId: databaseId });
  const old = (await versions())[0]!;
  await server.setClock(new Date((clock += 60 * 60_000)));
  await set([{ property: ids.last, to: null }]);
  expect((await versions())[0]!.did).toEqual(["Changed what Watered sets"]);
  await client.page.restore({ pageId: databaseId, versionId: old.id, emptying: {} });
  await vi.waitFor(() => expect(sets()).toEqual(before));
});
