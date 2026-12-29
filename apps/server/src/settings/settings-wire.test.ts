// Settings over the wire: what two clients change at the same time.

import { afterAll, beforeAll, expect, test } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer();
});
afterAll(async () => {
  await server?.stop();
});

test("favourites that two clients add and remove at once are all kept", async () => {
  const clients = [await connectClient(server), await connectClient(server)];
  const [one, other] = clients.map(({ client }) => client.settings);
  await one!.update({ favourites: ["project:old", "project:loom"] });
  await Promise.all([
    one!.setFavourite({ key: "page:plan", is: true }),
    other!.setFavourite({ key: "page:beds", is: true }),
    one!.setFavourite({ key: "project:old", is: false }),
  ]);
  const { favourites } = await other!.update({});
  expect(favourites[0]).toBe("project:loom");
  expect(favourites.slice(1).toSorted()).toEqual(["page:beds", "page:plan"]);
  for (const { close } of clients) close();
});
