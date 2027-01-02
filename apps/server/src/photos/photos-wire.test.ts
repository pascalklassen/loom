// Photos from Pexels, over the wire: the key, the person's search, and Claude's, for the
// cover of a Page. Pexels is a stand-in on this computer.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Page, PermissionMode } from "@loom/contract";
import { AgentChat } from "../testing/fake-agent.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const dot = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);
const goodKey = "563492ad6f91700001000001";

const onPexels = (id: number, more: object = {}) => ({
  id,
  width: 6000,
  height: 4000,
  url: `https://www.pexels.com/photo/sea-${id}/`,
  photographer: "Mara  Lind",
  photographer_url: "https://www.pexels.com/@mara",
  photographer_id: 7,
  avg_color: "#6E633A",
  src: { original: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.png` },
  liked: false,
  alt: "A calm sea\nat dawn",
  ...more,
});

let photos: object[] = [];
let status = 200;
let asked: { host: string; url: URL; key: string | undefined }[] = [];
let websites: Server;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;

beforeAll(async () => {
  websites = createServer((request, response) => {
    const host = request.headers.host!;
    const url = new URL(request.url!, `http://${host}`);
    asked.push({ host, url, key: request.headers.authorization });
    if (host !== "api.pexels.com") return void response.end(dot);
    if (request.headers.authorization !== goodKey) return void response.writeHead(401).end("{}");
    if (status !== 200) return void response.writeHead(status).end("{}");
    const next_page = url.searchParams.get("page") === "1" ? { next_page: "https://…" } : {};
    response.end(JSON.stringify({ page: 1, photos, ...next_page }));
  });
  await new Promise<void>((resolve) => websites.listen(0, "127.0.0.1", resolve));
  const { port } = websites.address() as AddressInfo;
  const names = Object.fromEntries(
    ["api.pexels.com", "images.pexels.com"].map((name) => [name, [["93.184.215.14"]]]),
  );
  const web = JSON.stringify({ names, websites: port, home: port });
  server = await spawnServer(["--agent", "fake", "--web", web]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  websites?.closeAllConnections();
  websites?.close();
});
beforeEach(async () => {
  [photos, status] = [[onPexels(11), onPexels(12, { alt: null, avg_color: "blue" })], 200];
  await loom.client.photo.setKey({ key: goodKey });
  asked = [];
});

const keyFile = () => join(server.dataDir, "pexels-key");
const newPage = async (): Promise<string> =>
  (
    await loom.client.page.create({
      projectId,
      workspaceId: null,
      parentId: null,
      title: "Sea",
    })
  ).id;
async function pageOf(id: string): Promise<Page | undefined> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data.find((page) => page.id === id);
  }
  return undefined;
}

test("a key is kept once Pexels takes it, for the owner's eyes only", async () => {
  await loom.client.photo.setKey({ key: null });
  expect(await loom.client.photo.hasKey()).toBe(false);
  expect(await loom.client.photo.search({ words: "sea" })).toEqual({ trouble: "no-key" });
  expect(asked).toEqual([]);

  expect(await loom.client.photo.setKey({ key: "wrong" })).toEqual({ trouble: "wrong-key" });
  expect(await loom.client.photo.setKey({ key: "two\r\nlines" })).toEqual({
    trouble: "wrong-key",
  });
  status = 503;
  expect(await loom.client.photo.setKey({ key: goodKey })).toEqual({ trouble: "not-reached" });
  expect(await loom.client.photo.hasKey()).toBe(false);

  // It is right, if used up for this hour.
  status = 429;
  expect(await loom.client.photo.setKey({ key: ` ${goodKey} ` })).toEqual({ trouble: null });
  expect(await loom.client.photo.hasKey()).toBe(true);
  expect(readFileSync(keyFile(), "utf8")).toBe(goodKey);
  expect(process.platform === "win32" || (statSync(keyFile()).mode & 0o777) === 0o600).toBe(true);
  // Nowhere else, so in no backup either.
  const holdIt = readdirSync(server.dataDir)
    .map((name) => join(server.dataDir, name))
    .filter((path) => statSync(path).isFile() && readFileSync(path).includes(goodKey));
  expect(holdIt).toEqual([keyFile()]);
});

test("a search gives what Loom can use, in the person's language", async () => {
  photos.push(
    onPexels(13, { src: { original: "https://images.example.com/13.png" } }),
    onPexels(14, { url: "https://pexels.com.example.com/14" }),
    { id: "nonsense" },
  );
  const by = { name: "Mara Lind", page: "https://www.pexels.com/photo/sea-11/" };
  expect(await loom.client.photo.search({ words: " calm sea " })).toEqual({
    photos: [
      { id: 11, shows: "A calm sea at dawn", by, colour: "#6E633A" },
      {
        id: 12,
        shows: "",
        by: { ...by, page: "https://www.pexels.com/photo/sea-12/" },
        colour: null,
      },
    ],
    more: true,
  });
  const [{ url, key }] = asked as [(typeof asked)[number]];
  expect(key).toBe(goodKey);
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    query: "calm sea",
    orientation: "landscape",
    locale: "en-US",
    page: "1",
  });
  await loom.client.settings.update({ language: "de-DE" });
  expect(await loom.client.photo.search({ words: "meer", page: 2 })).toMatchObject({
    more: false,
  });
  expect(asked.at(-1)!.url.searchParams.get("locale")).toBe("de-DE");
  await loom.client.settings.update({ language: "en-US" });

  status = 429;
  expect(await loom.client.photo.search({ words: "sea" })).toEqual({ trouble: "too-often" });
});

const small = (id: string, headers: Record<string, string> = { cookie: server.cookie }) =>
  rawRequest(server.port, { path: `/photos/${id}`, headers });

test("only what was found has a picture, and Loom keeps its own copy of one", async () => {
  await loom.client.photo.search({ words: "sea" });
  asked = [];
  expect(await small("11")).toMatchObject({ status: 200 });
  expect((await small("11")).headers["content-type"]).toBe("image/png");
  // Pexels' key goes to nobody but its search.
  expect(asked.map(({ key }) => key)).toEqual([undefined, undefined]);
  expect((await small("99")).status).toBe(404);
  expect((await small("11%2F..%2F12")).status).toBe(404);
  expect((await small("11", {})).status).toBe(401);
  expect(asked).toHaveLength(2);

  const { picture } = await loom.client.photo.take({ id: 11 });
  expect(picture).toMatchObject({
    name: "pexels-photo-11.png",
    by: { name: "Mara Lind", page: "https://www.pexels.com/photo/sea-11/" },
  });
  expect(asked.at(-1)!.url.searchParams.get("w")).toBe("2400");
  expect((await loom.client.photo.take({ id: 99 })).picture).toBeNull();

  // Who took it stays with the cover.
  const pageId = await newPage();
  const { id, name, by } = picture!;
  const to = { of: { type: "picture", id, name, by }, height: "low", at: 50 } as const;
  await loom.client.page.setStyle({ pageId, change: { part: "cover", to } });
  expect((await pageOf(pageId))?.style?.cover).toEqual(to);
  const elsewhere = { ...by, page: "https://example.com/" };
  await expect(
    loom.client.page.setStyle({
      pageId,
      change: { part: "cover", to: { ...to, of: { ...to.of, by: elsewhere } } },
    }),
  ).rejects.toThrow("Input validation failed");
});

const chatWith = (mode: PermissionMode) => AgentChat.start(loom, projectId, mode);

test("Claude looks at photos and makes one a cover, by its number", async () => {
  const pageId = await newPage();
  const chat = await chatWith("full-access");
  await chat.calls("read", { page: pageId });
  // One it hasn't found.
  const early = await chat.calls("edit", { edits: [{ page: pageId, cover: { photo: 21 } }] });
  expect(early).toMatchObject({ isError: true });
  expect(early.text).toContain("find_photos");
  expect(asked).toEqual([]);

  photos = [onPexels(21), onPexels(22)];
  const found = await chat.calls("find_photos", { words: "calm sea", color: "#3d7ea6" });
  expect(found.isError).toBe(false);
  expect(found.text).toContain("- 21: A calm sea at dawn, by Mara Lind, mostly #6E633A");
  expect(found.text.match(/\[image\]/g)).toHaveLength(2);
  expect(asked[0]!.url.searchParams.get("color")).toBe("#3d7ea6");

  const both = { photo: 21, gradient: ["#000000", "#ffffff"] };
  expect(await chat.calls("edit", { edits: [{ page: pageId, cover: both }] })).toMatchObject({
    isError: true,
  });
  const done = await chat.calls("edit", {
    edits: [{ page: pageId, cover: { photo: 21, height: "low", at: 70 } }],
  });
  expect(done.isError).toBe(false);
  expect((await pageOf(pageId))?.style?.cover).toMatchObject({
    of: { type: "picture", by: { name: "Mara Lind" } },
    height: "low",
    at: 70,
  });
  expect((await chat.calls("read", { page: pageId })).text).toContain("a photo by Mara Lind");
});

test("a photo it found can be tried out on the copy, and is the person's once that is taken over", async () => {
  const pageId = await newPage();
  const chat = await chatWith("full-access");
  photos = [onPexels(21)];
  await chat.calls("find_photos", { words: "calm sea" });
  const edit = { edits: [{ page: pageId, cover: { photo: 21 } }] };
  const tried = await chat.calls("try_out", {
    steps: [
      { tool: "read", input: { page: pageId } },
      { tool: "edit", input: edit },
      { tool: "read", input: { page: pageId } },
    ],
  });
  expect(tried.text).toContain("a photo by Mara Lind");
  expect((await pageOf(pageId))?.style?.cover).toBeUndefined();
  const taken = await chat.calls("take_over", { steps: [2] });
  expect(taken).toMatchObject({ isError: false });
  expect((await pageOf(pageId))?.style?.cover).toMatchObject({
    of: { type: "picture", by: { name: "Mara Lind" } },
  });
});

test("Claude's search asks first, as one of the web does, and a no sends nothing", async () => {
  const chat = await chatWith("ask");
  const call = `loom find_photos ${JSON.stringify({ words: "calm sea" })}`;
  const allow = await chat.upToAsking(call);
  expect(asked).toEqual([]);
  await allow();
  expect(asked.length).toBeGreaterThan(0);
});

test("a chat across all Projects has no way to Pexels", async () => {
  const pageId = await newPage();
  await loom.client.photo.search({ words: "sea" });
  asked = [];
  const chat = await AgentChat.start(loom, null, "full-access");
  const found = await chat.calls("find_photos", { words: "calm sea" });
  expect(found).toMatchObject({ isError: true });
  const edit = { edits: [{ page: pageId, cover: { photo: 11 } }] };
  expect(await chat.calls("edit", edit)).toMatchObject({ isError: true });
  expect(asked).toEqual([]);
});
