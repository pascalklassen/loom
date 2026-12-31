// The loopback guards against the real server entry, started under Node.

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { rawRequest, spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer();
});
afterAll(async () => {
  await server?.stop();
});

const healthCall = () => ({ method: "POST", path: "/rpc/system/health", body: "{}" });

describe("Host", () => {
  test.each([
    ["a foreign name", "evil.example:80"],
    ["the right name on another port", "127.0.0.1:1"],
    ["a rebinding name with the right port", "attacker.test:PORT"],
    ["no port", "localhost"],
  ])("%s gets 421", async (_label, host) => {
    const headers = { host: host.replace("PORT", String(server.port)), cookie: server.cookie };
    expect((await rawRequest(server.port, { headers })).status).toBe(421);
    const upgrade = { ...headers, origin: server.origin, upgrade: "websocket" };
    expect((await rawRequest(server.port, { path: "/ws", headers: upgrade })).status).toBe(421);
  });

  test("localhost with the right port is accepted", async () => {
    const headers = { host: `localhost:${server.port}`, cookie: server.cookie };
    const origin = `http://localhost:${server.port}`;
    const response = await rawRequest(server.port, {
      ...healthCall(),
      headers: { ...headers, origin },
    });
    expect(response.status).toBe(200);
  });
});

describe("Origin", () => {
  test.each([
    ["a foreign origin", "http://evil.example"],
    ["the other loopback name", "http://localhost:PORT"],
    ["another port", "http://127.0.0.1:1"],
    ["https", "https://127.0.0.1:PORT"],
    ["missing", null],
  ])("%s on a POST gets 403", async (_label, origin) => {
    const headers: Record<string, string> = { cookie: server.cookie };
    if (origin) headers.origin = origin.replace("PORT", String(server.port));
    expect((await rawRequest(server.port, { ...healthCall(), headers })).status).toBe(403);
  });

  test("a bearer token with no cookie needs no Origin, as the CLI sends none", async () => {
    const bearer = { authorization: `Bearer ${server.secret}` };
    expect((await rawRequest(server.port, { ...healthCall(), headers: bearer })).status).toBe(200);
    const upgrade = { ...bearer, upgrade: "websocket" };
    expect((await rawRequest(server.port, { path: "/ws", headers: upgrade })).status).toBe(101);
  });

  test("a cookie with a foreign Origin is still refused, with or without a bearer token", async () => {
    const foreign = { origin: "http://evil.example", cookie: server.cookie };
    expect((await rawRequest(server.port, { ...healthCall(), headers: foreign })).status).toBe(403);
    const both = { ...foreign, authorization: `Bearer ${server.secret}` };
    expect((await rawRequest(server.port, { ...healthCall(), headers: both })).status).toBe(403);
  });

  test("a wrong bearer token with no Origin gets 401, not through", async () => {
    const headers = { authorization: "Bearer nope" };
    expect((await rawRequest(server.port, { ...healthCall(), headers })).status).toBe(401);
  });

  test.each([
    ["a foreign origin", "http://evil.example"],
    ["missing", null],
  ])("%s on a WebSocket upgrade gets 403", async (_label, origin) => {
    const headers: Record<string, string> = { cookie: server.cookie, upgrade: "websocket" };
    if (origin) headers.origin = origin;
    expect((await rawRequest(server.port, { path: "/ws", headers })).status).toBe(403);
  });
});

describe("credential", () => {
  test("no credential gets 401, the web bundle included", async () => {
    const origin = server.origin;
    expect((await rawRequest(server.port, { path: "/" })).status).toBe(401);
    expect((await rawRequest(server.port, { path: "/assets/app.js" })).status).toBe(401);
    const call = await rawRequest(server.port, { ...healthCall(), headers: { origin } });
    expect(call.status).toBe(401);
    const upgrade = { origin, upgrade: "websocket" };
    expect((await rawRequest(server.port, { path: "/ws", headers: upgrade })).status).toBe(401);
  });

  test("a page load without one gets 401 with a page that checks from inside the site", async () => {
    const page = await rawRequest(server.port, {
      path: "/needs-you",
      headers: { "sec-fetch-dest": "document", accept: "text/html" },
    });
    expect(page.status).toBe(401);
    expect(page.headers["content-type"]).toMatch(/^text\/html/);
    expect(page.body).toContain('<script type="module" src="/relaunch.js">');
    const script = await rawRequest(server.port, { path: "/relaunch.js" });
    expect(script.status).toBe(200);
    expect(script.body).toContain('fetch("/auth/status")');
  });

  test("a wrong cookie or token gets 401", async () => {
    const origin = server.origin;
    const wrongCookie = { origin, cookie: `loom_session_${server.port}=nope` };
    expect((await rawRequest(server.port, { ...healthCall(), headers: wrongCookie })).status).toBe(
      401,
    );
    const otherPort = { origin, cookie: `loom_session_1=${server.secret}` };
    expect((await rawRequest(server.port, { ...healthCall(), headers: otherPort })).status).toBe(
      401,
    );
    const wrongToken = { origin, authorization: "Bearer nope" };
    expect((await rawRequest(server.port, { ...healthCall(), headers: wrongToken })).status).toBe(
      401,
    );
  });

  test("a valid cookie gets 200", async () => {
    const headers = { origin: server.origin, cookie: server.cookie };
    const response = await rawRequest(server.port, { ...healthCall(), headers });
    expect(response.status).toBe(200);
    expect(JSON.parse(response.body)).toMatchObject({ json: { status: "ok" } });
  });

  test("a valid cookie opens the WebSocket", async () => {
    const headers = { origin: server.origin, cookie: server.cookie, upgrade: "websocket" };
    expect((await rawRequest(server.port, { path: "/ws", headers })).status).toBe(101);
  });

  test("a valid bearer token gets 200", async () => {
    const headers = { origin: server.origin, authorization: `Bearer ${server.secret}` };
    expect((await rawRequest(server.port, { ...healthCall(), headers })).status).toBe(200);
  });
});

test("responses keep a browser from looking up the hosts of links by itself", async () => {
  const response = await rawRequest(server.port, { path: "/login" });
  expect(response.headers["x-dns-prefetch-control"]).toBe("off");
});

test("a custom block's frame keeps its lock, and is nobody's without a sign-in", async () => {
  expect((await rawRequest(server.port, { path: "/block-frame" })).status).toBe(401);
  const { status, headers } = await rawRequest(server.port, {
    path: "/block-frame",
    headers: { cookie: server.cookie },
  });
  expect(status).toBe(200);
  expect(headers["content-security-policy"]).toBe(
    "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
  );
  // Without it WebRTC gets out through all of the above.
  expect(headers["connection-allowlist"]).toBe("(response-origin)");
  expect(headers["x-dns-prefetch-control"]).toBe("off");
});

test("the frame of a website shows others but not Loom, and is nobody's without a sign-in", async () => {
  expect((await rawRequest(server.port, { path: "/embed-frame" })).status).toBe(401);
  const { status, headers } = await rawRequest(server.port, {
    path: "/embed-frame",
    headers: { cookie: server.cookie },
  });
  expect(status).toBe(200);
  expect(headers["content-security-policy"]).toBe(
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src https:; form-action 'none'; base-uri 'none'; frame-ancestors 'self'",
  );
  expect(headers["referrer-policy"]).toBe("no-referrer");
});

test("responses carry the Content-Security-Policy", async () => {
  const response = await rawRequest(server.port, { path: "/login" });
  expect(response.status).toBe(200);
  expect(response.headers["content-security-policy"]).toMatch(
    // A picture that is still being sent shows from the window's own memory.
    /^default-src 'self'; img-src 'self' blob:;/,
  );
  expect(response.headers["access-control-allow-origin"]).toBeUndefined();
});
