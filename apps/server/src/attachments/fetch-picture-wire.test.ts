// Pictures fetched from a website, for a paste, over the wire. The web is a stand-in
// on this computer: one server for every address on the internet, and one that is
// asked for any other, which must never hear of it.

import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { attachmentUrl } from "@loom/contract";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { idOf } from "../testing/send-attachment.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/** A 1×1 picture, and one that says it is 1600×1200. */
const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const photo = Buffer.from(dot);
photo.writeUInt32BE(1600, 16);
photo.writeUInt32BE(1200, 20);
const page = "<!doctype html><title>Not a picture</title>";

const website = "93.184.215.14";
const routerAtHome = "192.168.178.1";
/** What was asked of the websites, and of everything that is none. */
let asked: { host: string; path: string; headers: Record<string, unknown> }[] = [];
let atHome: string[] = [];

const answers: Record<string, RequestListener> = {
  "/beans.png": (_request, response) => response.end(photo),
  "/photo.php": (_request, response) =>
    response.writeHead(200, { "content-type": "text/html" }).end(photo),
  "/page.png": (_request, response) =>
    response.writeHead(200, { "content-type": "image/png" }).end(page),
  "/gone.png": (_request, response) => response.writeHead(404).end(photo),
  "/huge.png": (_request, response) =>
    response.writeHead(200, { "content-length": 100 * 1024 * 1024 + 1 }).write(photo),
  // It doesn't say how much there is.
  "/endless.png": (_request, response) => {
    response.write(photo);
    const more = Buffer.alloc(1024 * 1024);
    const go = () => {
      while (!response.destroyed && response.write(more));
    };
    response.on("drain", go);
    go();
  },
  "/cut.png": (_request, response) => {
    response.writeHead(200, { "content-length": photo.length + 10 });
    response.write(photo, () => response.destroy());
  },
  "/packed.png": (_request, response) =>
    response.writeHead(200, { "content-encoding": "gzip" }).end(photo),
  "/round.png": (_request, response) =>
    response.writeHead(302, { location: "/round.png" }).end(photo),
  "/moved.png": (_request, response) => response.writeHead(301, { location: "beans.png" }).end(),
  "/to": (request, response) => {
    const location = new URL(request.url!, "http://x").searchParams.get("place")!;
    // A header has bytes, no letters.
    response.writeHead(302, { location: Buffer.from(location).toString("latin1") }).end();
  },
};

const listen = async (listener: RequestListener): Promise<[Server, number]> => {
  const made = createServer(listener);
  await new Promise<void>((resolve) => made.listen(0, "127.0.0.1", resolve));
  return [made, (made.address() as AddressInfo).port];
};

let server: SpawnedServer;
let loom: WsClient;
const servers: Server[] = [];
beforeAll(async () => {
  const [websites, port] = await listen((request, response) => {
    const { pathname } = new URL(request.url!, "http://x");
    asked.push({ host: request.headers.host!, path: request.url!, headers: request.headers });
    (answers[pathname] ?? answers["/gone.png"]!)(request, response);
  });
  const [home, homePort] = await listen((request, response) => {
    atHome.push(request.url!);
    response.end(photo);
  });
  servers.push(websites, home);
  const web = {
    websites: port,
    home: homePort,
    names: {
      "garden.example": [[website]],
      "home.example": [["127.0.0.1"]],
      "lan.example": [[routerAtHome]],
      "tailnet.example": [["100.101.102.103"]],
      "tailnet6.example": [["fd7a:115c:a1e0::53"]],
      "both.example": [[website, routerAtHome]],
      "nowhere.example": [[]],
      // It leads elsewhere the second time it is looked up.
      "turning.example": [[website], ["127.0.0.1"]],
    },
  };
  // A proxy that is set for this computer would look names up by itself.
  const proxy = `http://127.0.0.1:${homePort}`;
  server = await spawnServer(["--agent", "fake", "--web", JSON.stringify(web)], {
    env: { NODE_USE_ENV_PROXY: "1", HTTP_PROXY: proxy, http_proxy: proxy, NO_PROXY: "" },
  });
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const each of servers) {
    each.closeAllConnections();
    each.close();
  }
});
beforeEach(() => {
  [asked, atHome] = [[], []];
});

const fetched = async (address: string) =>
  (await loom.client.attachment.fetchPicture({ address })).picture;
const keptFiles = () => readdir(join(server.dataDir, "attachments")).catch(() => []);

test("a picture becomes Loom's own copy, with its name and its size", async () => {
  const picture = await fetched("http://garden.example/beans.png?size=large#top");
  expect(picture).toEqual({
    id: idOf(photo),
    name: "beans.png",
    size: photo.length,
    width: 1600,
    height: 1200,
  });
  const own = await fetch(`${server.origin}${attachmentUrl(picture!.id, picture!.name)}`, {
    headers: { cookie: server.cookie },
  });
  expect(own.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await own.arrayBuffer())).toEqual(photo);
});

test("the website is told nothing: no cookie, no sign-in, no page", async () => {
  await fetched("http://kim:word@garden.example/beans.png");
  expect(asked).toHaveLength(1);
  const { host, path, headers } = asked[0]!;
  expect([host, path]).toEqual(["garden.example", "/beans.png"]);
  expect(Object.keys(headers).toSorted()).toEqual([
    "accept",
    "accept-encoding",
    "connection",
    "host",
    "user-agent",
  ]);
});

test("it is called by what it is inside, whatever its address ends in", async () => {
  expect((await fetched("http://garden.example/photo.php"))?.name).toBe("photo.png");
  expect((await fetched("http://garden.example/moved.png"))?.name).toBe("moved.png");
});

test.each([
  ["a page that says it is a picture", "http://garden.example/page.png"],
  ["one that isn't there", "http://garden.example/gone.png"],
  ["one that says it is larger than 100 MB", "http://garden.example/huge.png"],
  ["one that never ends", "http://garden.example/endless.png"],
  ["one that is cut off", "http://garden.example/cut.png"],
  ["one that is packed", "http://garden.example/packed.png"],
  ["one that sends on for ever", "http://garden.example/round.png"],
  ["a name that leads nowhere", "http://nowhere.example/beans.png"],
  ["a name nobody has", "http://nobody.example/beans.png"],
  ["a file of this computer", "file:///etc/hostname"],
  ["another kind of server", "ftp://garden.example/beans.png"],
  ["the address's own bytes", `data:image/png;base64,${dot.toString("base64")}`],
  ["no address", "beans.png"],
])("nothing is kept of %s", async (_what, address) => {
  const before = await keptFiles();
  expect(await fetched(address)).toBeNull();
  expect(await keptFiles()).toEqual(before);
  expect(atHome).toEqual([]);
});

/** Each leads to something that isn't on the internet. */
const refused: [what: string, address: string][] = [
  ["this computer", "http://127.0.0.1/beans.png"],
  ["this computer, by name", "http://localhost/beans.png"],
  ["this computer, in short", "http://127.1/beans.png"],
  ["this computer, as one number", "http://2130706433/beans.png"],
  ["this computer, in hex", "http://0x7f.0.0.1/beans.png"],
  ["this computer, in octal", "http://0177.0.0.1/beans.png"],
  ["this computer, in wide letters", "http://１２７.０.０.１/beans.png"],
  ["this computer, in IPv6", "http://[::1]/beans.png"],
  ["this computer, IPv4 in IPv6", "http://[::ffff:127.0.0.1]/beans.png"],
  ["this computer, by a name that points there", "http://home.example/beans.png"],
  ["any address of this computer", "http://0.0.0.0/beans.png"],
  ["the local network", `http://${routerAtHome}/beans.png`],
  ["the local network, by a name", "http://lan.example/beans.png"],
  ["the local network, by one of a name's addresses", "http://both.example/beans.png"],
  ["the local network, 6to4", "http://[2002:c0a8:b201::1]/beans.png"],
  ["link-local", "http://169.254.169.254/latest/meta-data"],
  ["the tailnet", "http://100.101.102.103/beans.png"],
  ["the tailnet, by a name", "http://tailnet.example/beans.png"],
  ["the tailnet, in IPv6", "http://tailnet6.example/beans.png"],
  ["many at once", "http://239.255.255.250/beans.png"],
  ["a reserved one", "http://240.0.0.1/beans.png"],
];

test.each(refused)("%s is never asked", async (_what, address) => {
  expect(await fetched(address)).toBeNull();
  expect(asked).toEqual([]);
  expect(atHome).toEqual([]);
});

test.each(refused)("%s is never asked when a website sends on to it", async (_what, address) => {
  const place = `http://garden.example/to?place=${encodeURIComponent(address)}`;
  expect(await fetched(place)).toBeNull();
  // Also at the end of a longer way.
  expect(await fetched(`http://garden.example/to?place=${encodeURIComponent(place)}`)).toBeNull();
  expect(asked).toHaveLength(3);
  expect(atHome).toEqual([]);
});

test("a name is looked up once, so what it says the next time leads nowhere", async () => {
  expect(await fetched("http://turning.example/beans.png")).toMatchObject({ id: idOf(photo) });
  expect(asked).toHaveLength(1);
  // Now it says this computer.
  expect(await fetched("http://turning.example/beans.png")).toBeNull();
  expect(asked).toHaveLength(1);
  expect(atHome).toEqual([]);
});

test("why there is none isn't said", async () => {
  const why = await Promise.all(
    ["http://192.168.178.1/", "http://garden.example/gone.png", "http://nobody.example/"].map(
      (address) => loom.client.attachment.fetchPicture({ address }),
    ),
  );
  expect(why).toEqual([{ picture: null }, { picture: null }, { picture: null }]);
});

test("only a window that is signed in may ask", async () => {
  const body = JSON.stringify({ json: { address: "http://garden.example/beans.png" } });
  const ask = (headers: Record<string, string>) =>
    rawRequest(server.port, {
      method: "POST",
      path: "/rpc/attachment/fetchPicture",
      headers: { "content-type": "application/json", ...headers },
      body,
    });
  expect((await ask({ origin: server.origin })).status).toBe(401);
  expect((await ask({ cookie: server.cookie, origin: "http://evil.example" })).status).toBe(403);
  expect(asked).toEqual([]);
  expect((await ask({ cookie: server.cookie, origin: server.origin })).status).toBe(200);
  expect(asked).toHaveLength(1);
});
