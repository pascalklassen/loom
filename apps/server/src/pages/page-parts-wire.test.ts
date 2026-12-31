// Links to a block over the wire: the block keeps its id through every change of the text,
// and the links say what it says now.

import type { Page, PageSnapshot } from "@loom/contract";
import { pageSchema, readPage } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import { afterAll, beforeAll, expect, test } from "vitest";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "House" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const partsOf = async (id: string) =>
  (await now<Page[]>(await loom.client.page.list())).find((each) => each.id === id)!.parts;
const opened = async (pageId: string) =>
  now<PageSnapshot>(await loom.client.page.subscribe({ pageId }));

async function change(pageId: string, by: (tr: Transform, doc: Node) => unknown): Promise<void> {
  const { doc, version } = await opened(pageId);
  const before = readPage(doc);
  const tr = new Transform(before);
  by(tr, before);
  const steps = tr.steps.map((step) => step.toJSON() as { stepType: string });
  await loom.client.page.write({ pageId, client: "test", version, steps });
}
async function page(title: string, ...lines: unknown[]): Promise<string> {
  const where = { projectId, workspaceId: null, parentId: null };
  const { id } = await loom.client.page.create({ ...where, title });
  const wanted = readPage({ type: "doc", content: lines });
  await change(id, (tr, doc) => tr.replaceWith(0, doc.content.size, wanted.content));
  return id;
}

test("a block has one id, wherever it goes and whatever it says", async () => {
  const id = await page("Garden", line("Water"), line("Harvest"), line("Rest"));
  const at = readPage((await opened(id)).doc).child(0).nodeSize;
  const place = { at, words: "Harvest" };
  const { part } = await loom.client.page.namePart({ pageId: id, place });
  expect(await loom.client.page.namePart({ pageId: id, place })).toEqual({ part });
  expect(await partsOf(id)).toEqual([{ id: part, words: "Harvest" }]);

  await change(id, (tr) => tr.insert(at + 8, pageSchema.text(" notes")));
  expect(await partsOf(id)).toEqual([{ id: part, words: "Harvest notes" }]);

  let block: Node;
  await change(id, (tr, doc) => {
    block = doc.child(1);
    tr.delete(at, at + block.nodeSize);
  });
  expect(await partsOf(id)).toEqual([{ id: part, words: "Harvest notes", gone: true }]);
  expect(await loom.client.page.part({ pageId: id, part })).toBeNull();

  await change(id, (tr) => tr.insert(0, block));
  expect(await partsOf(id)).toEqual([{ id: part, words: "Harvest notes" }]);
  expect(await loom.client.page.part({ pageId: id, part })).toEqual({
    at: 0,
    words: "Harvest notes",
  });
});

test("one that isn't there gets no id", async () => {
  const id = await page("Shed", line("Tools"));
  await expect(
    loom.client.page.namePart({ pageId: id, place: { at: 900, words: "Paint" } }),
  ).rejects.toThrow("That block isn't in the text anymore.");
  expect(await partsOf(id)).toBeUndefined();
});

test("in a copy a link leads to the block of the copy", async () => {
  const id = await page("Plan", line("Beans"), line("See above"));
  const place = { at: 0, words: "Beans" };
  const { part } = await loom.client.page.namePart({ pageId: id, place });
  await change(id, (tr, doc) => {
    const link = doc.type.schema.nodes["pageLink"]!.create({ id, part });
    tr.insert(doc.content.size - 1, link);
  });
  const copy = await loom.client.page.duplicate({ pageId: id });
  const [own] = (await partsOf(copy.id))!;
  expect(own).toEqual({ id: expect.any(String), words: "Beans" });
  expect(own!.id).not.toBe(part);
  const linked = readPage((await opened(copy.id)).doc).lastChild!.lastChild!;
  expect(linked.attrs).toEqual({ id: copy.id, part: own!.id });
  const origin = "http://localhost:4010";
  const { markdown } = await loom.client.page.markdown({ pageId: id, origin });
  expect(markdown).toContain("Plan › Beans");
});
