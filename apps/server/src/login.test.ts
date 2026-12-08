// "Open in browser" (loopback-security.md): one-time login codes.

import { afterAll, beforeAll, expect, test } from "vitest";
import { Credentials } from "./credentials.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer();
});
afterAll(async () => {
  await server?.stop();
});

const exchange = (code: string, origin = server.origin) =>
  rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });

test("a code from the host signs a browser in, once", async () => {
  const code = await server.loginCode();
  expect(code).toMatch(/^[\w-]{22}$/); // 128 bits, base64url

  const first = await exchange(code);
  expect(first.status).toBe(204);
  const cookie = String(first.headers["set-cookie"]);
  // A Device's own token, never the launch secret (loopback-security.md).
  expect(cookie).toMatch(new RegExp(`^loom_session_${server.port}=[\\w-]{43};`));
  expect(cookie).not.toContain(server.secret);
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Strict/);
  expect(cookie).toMatch(/Path=\//);

  const reused = await exchange(code);
  expect(reused.status).toBe(401);
  expect(reused.headers["set-cookie"]).toBeUndefined();
});

test("the cookie from the exchange opens the app", async () => {
  const code = await server.loginCode();
  const cookie = String((await exchange(code)).headers["set-cookie"]).split(";")[0] ?? "";
  const call = await rawRequest(server.port, {
    method: "POST",
    path: "/rpc/system/health",
    headers: { origin: server.origin, cookie },
    body: "{}",
  });
  expect(call.status).toBe(200);
});

test("an exchange from a foreign origin is refused and does not spend the code", async () => {
  const code = await server.loginCode();
  expect((await exchange(code, "http://evil.example")).status).toBe(403);
  expect((await exchange(code)).status).toBe(204);
});

test("unknown or malformed codes get 401", async () => {
  expect((await exchange("made-up")).status).toBe(401);
  const malformed = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin },
    body: "not json",
  });
  expect(malformed.status).toBe(401);
});

test("a code older than 60 s fails", () => {
  let now = 1_000_000;
  const credentials = new Credentials({ now: () => now });
  const fresh = credentials.issueLoginCode();
  const stale = credentials.issueLoginCode();

  now += 59_999;
  expect(credentials.redeemLoginCode(fresh)).toBe(true);
  now += 1;
  expect(credentials.redeemLoginCode(stale)).toBe(false);
});
