// Cells of a table over the wire: titles, values, new rows and new values of a Choice in one
// act, which one Undo takes back. What each cell takes is worked out before (`cells.test.ts` of
// `@loom/databases`).

import type { LiveEvent, Page, PropertyType } from "@loom/contract";
import { optionsOf } from "@loom/databases";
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
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function rowsOf(databaseId: string): Promise<Page[]> {
  const list: AsyncIterable<LiveEvent<Page[], unknown>> = await loom.client.page.list();
  for await (const event of list) {
    if (event.type !== "snapshot") continue;
    return event.data
      .filter(({ parentId }) => parentId === databaseId)
      .toSorted((a, b) => a.position - b.position);
  }
  throw new Error("It didn't open");
}
const titlesIn = async (databaseId: string) => (await rowsOf(databaseId)).map(({ title }) => title);

/** Plants with a Choice and a Number: Fern over Oak. */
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
  const bed = await add("Bed", "choice");
  const height = await add("Height", "number");
  const oak = await client.page.create({ ...place, parentId: databaseId, title: "Oak" });
  const fern = await client.page.create({ ...place, parentId: databaseId, title: "Fern" });
  const window = await DatabaseWindow.open(loom, databaseId);
  const beds = () =>
    optionsOf(window.setup!.properties.find(({ id }) => id === bed.id)!).map(({ name }) => name);
  return { databaseId, bed, height, oak, fern, window, beds };
}

test("cells, rows and values come in one act, and go with one Undo", async () => {
  const { databaseId, bed, height, oak, fern, window, beds } = await plants();
  const { client } = loom;
  let { changes } = await client.database.giveCells({
    databaseId,
    options: [{ propertyId: bed.id, name: "South" }],
    rows: [
      { page: fern.id, title: "Tree fern", values: { [bed.id]: "South", [height.id]: 2 } },
      { page: oak.id, values: { [bed.id]: "South" } },
    ],
    added: [
      { title: "Moss", values: { [height.id]: 0.1 } },
      { title: "Ivy", values: { [bed.id]: "South" } },
    ],
    under: oak.id,
  });
  expect(await titlesIn(databaseId)).toEqual(["Tree fern", "Oak", "Moss", "Ivy"]);
  await vi.waitFor(() => expect(beds()).toEqual(["South"]));
  const south = optionsOf(window.setup!.properties.find(({ id }) => id === bed.id)!)[0]!.id;
  const [, , moss, ivy] = await rowsOf(databaseId);
  await vi.waitFor(() => expect(window.values(ivy!.id)).toEqual({ [bed.id]: south }));
  expect(window.values(fern.id)).toEqual({ [bed.id]: south, [height.id]: 2 });
  expect(window.values(moss!.id)).toEqual({ [height.id]: 0.1 });

  const back = await client.database.takeBack({ changes, withPages: true });
  expect(back.left).toEqual([]);
  expect(await titlesIn(databaseId)).toEqual(["Fern", "Oak"]);
  await vi.waitFor(() => expect(beds()).toEqual([]));
  expect(window.values(fern.id)).toEqual({});

  ({ changes } = await client.database.takeBack({
    changes: back.changes,
    restore: back.trashed,
  }));
  expect(await titlesIn(databaseId)).toEqual(["Tree fern", "Oak", "Moss", "Ivy"]);
  await vi.waitFor(() => expect(window.values(oak.id)).toEqual({ [bed.id]: south }));
});

test("it is all or nothing, and only for rows of that Database", async () => {
  const { databaseId, height, fern, window } = await plants();
  const { fern: elsewhere } = await plants();
  const nothing = { databaseId, options: [], added: [] };
  await expect(
    loom.client.database.giveCells({
      ...nothing,
      rows: [
        { page: fern.id, title: "Other", values: { [height.id]: 1 } },
        { page: elsewhere.id, title: "Other", values: {} },
      ],
    }),
  ).rejects.toThrow("This Page is no row anymore.");
  expect(await titlesIn(databaseId)).toEqual(["Fern", "Oak"]);
  expect(window.values(fern.id)).toEqual({});
});
