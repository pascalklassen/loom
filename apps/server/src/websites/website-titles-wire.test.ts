// The title of a website's page over the wire. The web is a stand-in on this computer, as for
// pictures (attachments/fetch-picture-wire.test.ts, which also tries every address that
// mustn't be asked: the way there is the same).

import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const html = { "content-type": "text/html; charset=utf-8" };
const sends =
  (body: string, headers: Record<string, string | number> = html, status = 200): RequestListener =>
  (_request, response) =>
    response.writeHead(status, headers).end(body);
const answers: Record<string, RequestListener> = {
  "/beans": sends("<title>Sowing beans</title>"),
  "/short": sends("", { location: "/beans" }, 302),
  "/private": sends("", { location: "http://accounts.garden.example/hello" }, 302),
  "/mine": sends("", { location: "/login?next=mine" }, 302),
  "/hello": sends("<title>Sign in</title>"),
  "/login": sends("<title>Sign in</title>"),
  "/file": sends("<title>No</title>", { "content-type": "application/pdf" }),
  "/packed": sends("<title>No</title>", { ...html, "content-encoding": "gzip" }),
  "/gone": sends("<title>Not found</title>", html, 404),
  "/cut": (_request, response) => {
    response.writeHead(200, html).write("<title>Sowing be");
    setTimeout(() => response.write("ans</ti"), 30);
    // It never ends: nothing waits for that.
    setTimeout(() => response.write("tle>"), 60);
  },
  "/endless": (_request, response) => {
    response.writeHead(200, html);
    const go = () => {
      while (!response.destroyed && response.write("a".repeat(1024 * 256)));
    };
    response.on("drain", go);
    go();
  },
};

let server: SpawnedServer;
let loom: WsClient;
let websites: Server;
let asked: { path: string; headers: Record<string, unknown> }[] = [];
beforeAll(async () => {
  websites = createServer((request, response) => {
    asked.push({ path: request.url!, headers: request.headers });
    const { pathname } = new URL(request.url!, "http://x");
    (answers[pathname] ?? answers["/gone"]!)(request, response);
  });
  await new Promise<void>((resolve) => websites.listen(0, "127.0.0.1", resolve));
  const { port } = websites.address() as AddressInfo;
  const address = "93.184.215.14";
  const names = {
    "garden.example": [[address]],
    "accounts.garden.example": [[address]],
    "home.example": [["127.0.0.1"]],
  };
  const web = JSON.stringify({ websites: port, home: port, names });
  server = await spawnServer(["--agent", "fake", "--web", web]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  websites?.closeAllConnections();
  websites?.close();
});
beforeEach(() => {
  asked = [];
});

const titleOf = async (address: string) => (await loom.client.website.title({ address })).title;

test("a page's title is read, also where an address sends on to it", async () => {
  expect(await titleOf("https://garden.example/beans?a=1#top")).toBe("Sowing beans");
  expect(await titleOf("https://garden.example/short")).toBe("Sowing beans");
  expect(await titleOf("https://garden.example/cut")).toBe("Sowing beans");
  // Nobody hears who asks, or from where.
  const { cookie, referer, authorization } = asked[0]!.headers;
  expect([cookie, referer, authorization]).toEqual([undefined, undefined, undefined]);
});

test("a door's title isn't that of what is behind it, unless the link is to the door", async () => {
  expect(await titleOf("https://garden.example/private")).toBeNull();
  expect(await titleOf("https://garden.example/mine")).toBeNull();
  expect(await titleOf("https://garden.example/login")).toBe("Sign in");
});

test.each(["file", "packed", "gone", "endless"])("there is none in /%s", async (path) => {
  expect(await titleOf(`https://garden.example/${path}`)).toBeNull();
});

test("nothing that isn't on the internet is asked", async () => {
  for (const place of ["http://home.example/beans", "http://127.0.0.1/beans", "file:///beans"]) {
    expect(await titleOf(place)).toBeNull();
  }
  expect(asked).toEqual([]);
});
