// Devices over the wire (plan step 6.2): sign-in links, cookies that outlive
// a restart, and revocation that shuts a Device out at once.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let owner: WsClient;
beforeAll(async () => {
  server = await spawnServer();
  owner = await connectClient(server);
});
afterAll(async () => {
  owner?.close();
  await server?.stop();
});

function exchange(target: SpawnedServer, code: string, headers: Record<string, string> = {}) {
  return rawRequest(target.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: target.origin, "content-type": "application/json", ...headers },
    body: JSON.stringify({ code }),
  });
}

/** Signs in through a sign-in link; returns the Device's cookie (`name=token`). */
async function signIn(target: SpawnedServer, client: WsClient["client"]): Promise<string> {
  const { url } = await client.device.link();
  const response = await exchange(target, url.split("#")[1]!, {
    "user-agent": "Mozilla/5.0 (Linux; Android 15) Chrome/141.0.0.0 Mobile Safari/537.36",
  });
  expect(response.status).toBe(204);
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

function health(target: SpawnedServer, cookie: string) {
  return rawRequest(target.port, {
    method: "POST",
    path: "/rpc/system/health",
    headers: { origin: target.origin, cookie },
    body: "{}",
  });
}

test("a sign-in link makes a Device named from its browser, with its own cookie", async () => {
  const before = await owner.client.device.link();
  expect(before.url).toMatch(new RegExp(`^${server.origin}/login#[\\w-]{22}$`));
  const cookie = await signIn(server, owner.client);
  const [name, token] = cookie.split("=");
  expect(name).toBe(`loom_session_${server.port}`);
  expect(token).not.toBe(server.secret);
  expect((await health(server, cookie)).status).toBe(200);

  const device = await connectClient(server, { cookie });
  const { deviceId } = await device.client.device.self();
  expect(deviceId).not.toBeNull();
  const events = await owner.client.device.list();
  const first = await events.next();
  expect(first.value).toMatchObject({ type: "snapshot" });
  const listed = (first.value as { data: { id: string; name: string }[] }).data;
  expect(listed.find((entry) => entry.id === deviceId)?.name).toBe("Chrome on Android");
  expect((await owner.client.device.self()).deviceId).toBeNull();
  device.close();
});

test("a link works once, and a new link spends the unused one", async () => {
  const first = (await owner.client.device.link()).url.split("#")[1]!;
  const second = (await owner.client.device.link()).url.split("#")[1]!;
  expect((await exchange(server, first)).status).toBe(401);
  expect((await exchange(server, second)).status).toBe(204);
  expect((await exchange(server, second)).status).toBe(401);
});

test("a revoked Device gets 401 on its next call, and its open socket closes", async () => {
  const cookie = await signIn(server, owner.client);
  const device = await connectClient(server, { cookie });
  const { deviceId } = await device.client.device.self();
  const closed = new Promise((resolve) => device.socket.once("close", resolve));

  await owner.client.device.revoke({ id: deviceId! });
  await closed;
  expect((await health(server, cookie)).status).toBe(401);
});

test("the sign-in page learns whether this browser is signed in already", async () => {
  const status = (cookie?: string) =>
    rawRequest(server.port, {
      path: "/auth/status",
      headers: cookie ? { cookie } : {},
    }).then((response) => JSON.parse(response.body) as { server: string; signedIn: boolean });

  const anonymous = await status();
  expect(anonymous.signedIn).toBe(false);
  expect(anonymous.server).toMatch(/^Loom on /);
  expect((await status(await signIn(server, owner.client))).signedIn).toBe(true);
});

test("signing in again from a Device replaces it", async () => {
  const cookie = await signIn(server, owner.client);
  const code = (await owner.client.device.link()).url.split("#")[1]!;
  expect((await exchange(server, code, { cookie })).status).toBe(204);
  expect((await health(server, cookie)).status).toBe(401);
});

test("a Device's cookie still works after the server restarts", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-devices-restart-"));
  try {
    const first = await spawnServer([], { dataDir });
    const firstOwner = await connectClient(first);
    const token = (await signIn(first, firstOwner.client)).split("=")[1]!;
    firstOwner.close();
    await first.stop();

    const second = await spawnServer([], { dataDir });
    try {
      // The cookie name carries the port, which a test server picks afresh.
      const cookie = `loom_session_${second.port}=${token}`;
      expect((await health(second, cookie)).status).toBe(200);
      expect((await health(second, `loom_session_${second.port}=${first.secret}`)).status).toBe(
        401,
      );
    } finally {
      await second.stop();
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
