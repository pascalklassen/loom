// The desktop's port (loopback-security.md, "Ports"): a server started with
// --port 0 asks for the port it had last time, so tailscale serve and the
// Devices' cookies keep working across restarts of the app. If another
// program has taken it, it takes a new one and remembers that.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { spawnServer } from "./testing/spawn-server.ts";

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-port-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

// Each test starts the server twice; a Windows runner needs more than the default 5 s.
async function portOfAStart(): Promise<number> {
  const server = await spawnServer([], { dataDir });
  await server.stop();
  return server.port;
}

test("a restart gets the port the first start picked", async () => {
  const first = await portOfAStart();
  expect(readFileSync(join(dataDir, "port"), "utf8").trim()).toBe(String(first));
  expect(await portOfAStart()).toBe(first);
}, 20_000);

test("a port another program has taken is replaced, and the new one remembered", async () => {
  const first = await portOfAStart();
  const squatter = createServer();
  await new Promise<void>((resolve) => squatter.listen(first, "127.0.0.1", resolve));
  try {
    const second = await portOfAStart();
    expect(second).not.toBe(first);
    expect(readFileSync(join(dataDir, "port"), "utf8").trim()).toBe(String(second));
  } finally {
    await new Promise((resolve) => squatter.close(resolve));
  }
}, 20_000);
