// Presence over the wire (plan step 6.8): a client reports over its WebSocket,
// the server's "away" follows its input and lock, and a closed socket counts
// as gone. A report over plain HTTP has no connection to last for.

import { afterAll, beforeAll, expect, test } from "vitest";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer();
});
afterAll(async () => {
  await server?.stop();
});

const onScreen = { visible: true, idleMs: 1_000 };

async function presentSeenBy(watcher: Awaited<ReturnType<typeof connectClient>>) {
  return (await watcher.client.presence.state()).present;
}

test("away follows a client's input, its lock, and its socket closing", async () => {
  const watcher = await connectClient(server);
  const desktop = await connectClient(server);
  try {
    expect(await presentSeenBy(watcher)).toBe(false);

    await desktop.client.presence.report(onScreen);
    expect(await presentSeenBy(watcher)).toBe(true);

    await desktop.client.presence.report({ ...onScreen, idleMs: 3 * 60_000 });
    expect(await presentSeenBy(watcher)).toBe(false);

    await desktop.client.presence.report(onScreen);
    await desktop.client.presence.report({ ...onScreen, locked: true });
    expect(await presentSeenBy(watcher)).toBe(false);

    await desktop.client.presence.report(onScreen);
    expect(await presentSeenBy(watcher)).toBe(true);
    desktop.close();
    await expect.poll(() => presentSeenBy(watcher)).toBe(false);
  } finally {
    desktop.close();
    watcher.close();
  }
});

test("a report over plain HTTP is refused", async () => {
  const response = await rawRequest(server.port, {
    method: "POST",
    path: "/rpc/presence/report",
    headers: { origin: server.origin, cookie: server.cookie, "content-type": "application/json" },
    body: JSON.stringify({ json: onScreen }),
  });
  expect(response.status).toBe(400);
  expect(response.body).toContain("over the WebSocket");
});
