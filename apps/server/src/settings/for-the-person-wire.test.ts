// Numbers and dates over the wire, as the server writes and reads them for the person: as
// they chose it in Settings. What Claude reads is always written the same way
// (packages/databases/src/databases.test.ts).

import type { Formats } from "@loom/language";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { databaseOf, rowIn } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "House" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const properties = [
  { name: "Due", type: "date" },
  { name: "Price", type: "number" },
] as const;

test.each<[Formats, string]>([
  ["de-DE", "Rent 5 Jan 2027, 1.200,50 €"],
  ["en-US", "Rent Jan 5, 2027, €1,200.50"],
])("%s: a Template's title makes “%s”", async (way, title) => {
  const { client } = loom;
  await client.settings.update({ formats: way });
  const database = await databaseOf(loom, projectId, `Bills ${way}`, [...properties]);
  await client.database.changeProperty({
    databaseId: database.id,
    propertyId: database.ids.Price!,
    look: "euro",
  });
  const place = { projectId, workspaceId: null, parentId: database.id };
  const template = await client.page.create({
    ...place,
    title: "Rent {Due}, {Price}",
    template: true,
  });
  const values = { [database.ids.Due!]: "2027-01-05", [database.ids.Price!]: 1200.5 };
  const row = await client.page.create({ ...place, from: template.id, values });
  expect(row.title.replaceAll("\u00a0", " ")).toBe(title);
});

test("Search finds a number and a day whichever way they are typed", async () => {
  const database = await databaseOf(loom, projectId, "Boats", [...properties]);
  const row = await rowIn(loom, projectId, database, "Dory", { Due: "2027-03-09", Price: 4321.5 });
  for (const text of ["4.321,5", "4,321.5", "4321.5", "4321,5", "9 Mar 2027", "Mar 9, 2027"]) {
    await vi.waitFor(async () => {
      const { results } = await loom.client.search.find({ text, projectId: null, recent: [] });
      expect([text, ...results.map(({ id }) => id)]).toEqual([text, row.id]);
    });
  }
});
