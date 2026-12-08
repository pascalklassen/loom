// A server with a public origin (plan step 6.3): which Host and Origin it
// accepts, the cookie it issues through that origin, and where sign-in links
// point. A bad public origin stops it from starting.

import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { normalizePublicOrigin, publicOriginProblem } from "@loom/contract";
import { classifyAddress, sourceOf } from "./source-class.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "./testing/spawn-server.ts";
import { connectClient } from "./testing/ws-client.ts";

const name = "desk.example-tailnet.ts.net";
const origin = `https://${name}`;

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer(["--public-origin", origin]);
});
afterAll(async () => {
  await server?.stop();
});

const health = (headers: Record<string, string>) =>
  rawRequest(server.port, {
    method: "POST",
    path: "/rpc/system/health",
    headers: { cookie: server.cookie, ...headers },
    body: "{}",
  });

describe("Host and Origin", () => {
  test("the public host with its https origin is accepted", async () => {
    expect((await health({ host: name, origin })).status).toBe(200);
  });

  test("a loopback Host with the public origin is accepted, as when a proxy rewrites Host", async () => {
    expect((await health({ origin })).status).toBe(200);
  });

  test.each([
    ["another tailnet name", "other.example-tailnet.ts.net"],
    ["the public name on another port", `${name}:8443`],
  ])("%s gets 421", async (_label, host) => {
    expect((await health({ host, origin })).status).toBe(421);
  });

  test("the public host with an http origin gets 403", async () => {
    expect((await health({ host: name, origin: `http://${name}` })).status).toBe(403);
  });

  test("the public host with a loopback origin gets 403", async () => {
    expect((await health({ host: name, origin: server.origin })).status).toBe(403);
  });
});

test("a sign-in link points at the public origin, and its cookie is Secure", async () => {
  const owner = await connectClient(server);
  try {
    const { url } = await owner.client.device.link();
    expect(url).toMatch(new RegExp(`^${origin}/login#[\\w-]{22}$`));
    const exchange = await rawRequest(server.port, {
      method: "POST",
      path: "/auth/exchange",
      headers: {
        host: name,
        origin,
        "content-type": "application/json",
        "x-forwarded-for": "100.101.102.103",
      },
      body: JSON.stringify({ code: url.split("#")[1] }),
    });
    expect(exchange.status).toBe(204);
    const cookie = String(exchange.headers["set-cookie"]);
    expect(cookie).toMatch(/; Secure/);

    // The Device is seen from the tailnet on its next call through the proxy.
    const deviceCookie = cookie.split(";")[0]!;
    const seen = await rawRequest(server.port, {
      method: "POST",
      path: "/rpc/system/health",
      headers: { host: name, origin, cookie: deviceCookie, "x-forwarded-for": "100.101.102.103" },
      body: "{}",
    });
    expect(seen.status).toBe(200);
    const events = await owner.client.device.list();
    const snapshot = (await events.next()).value as { data: { lastSeenFrom: string | null }[] };
    expect(snapshot.data.map((device) => device.lastSeenFrom)).toContain("the tailnet");
  } finally {
    owner.close();
  }
});

test("a cookie issued on loopback is not Secure", async () => {
  const code = await server.loginCode();
  const exchange = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin, "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  expect(String(exchange.headers["set-cookie"])).not.toMatch(/Secure/);
});

test.each([
  ["http", "http://desk.example-tailnet.ts.net"],
  ["a path", `${origin}/loom`],
  ["a trailing slash", `${origin}/`],
  ["not a URL", "desk"],
])("a public origin with %s stops the server from starting", async (_label, bad) => {
  await expect(spawnServer(["--public-origin", bad])).rejects.toThrow(
    /exited 2.*Bad --public-origin/s,
  );
});

test("public origins are checked and normalised as people type them", () => {
  expect(publicOriginProblem(origin)).toBeNull();
  expect(publicOriginProblem(`${origin}:8443`)).toBeNull();
  expect(publicOriginProblem(`http://${name}`)).toMatch(/https/);
  expect(publicOriginProblem(`${origin}/x`)).toMatch(/nothing after the host/);
  expect(publicOriginProblem(`https://me:pw@${name}`)).toMatch(/user name/);
  expect(normalizePublicOrigin(`  https://DESK.Example-Tailnet.ts.net/ `)).toBe(origin);
  expect(normalizePublicOrigin(`${origin}/x`)).toBe(`${origin}/x`);
  expect(normalizePublicOrigin(`${origin}/?`)).toBe(`${origin}/?`);
});

test("addresses are labelled by where they are", () => {
  expect(classifyAddress("100.101.102.103")).toBe("the tailnet");
  expect(classifyAddress("fd7a:115c:a1e0::1")).toBe("the tailnet");
  expect(classifyAddress("192.168.1.20")).toBe("the local network");
  expect(classifyAddress("::ffff:10.0.0.4")).toBe("the local network");
  expect(classifyAddress("127.0.0.1")).toBe("this computer");
  expect(classifyAddress("8.8.8.8")).toBe("the internet");
  expect(classifyAddress("nonsense")).toBeNull();
  expect(sourceOf({ throughProxy: false, forwardedFor: undefined })).toBe("this computer");
  // A forwarded request whose route can't be seen leaves the label alone.
  expect(sourceOf({ throughProxy: false, forwardedFor: "100.101.102.103" })).toBeNull();
  expect(sourceOf({ throughProxy: true, forwardedFor: "100.101.102.103, 127.0.0.1" })).toBe(
    "the tailnet",
  );
});
