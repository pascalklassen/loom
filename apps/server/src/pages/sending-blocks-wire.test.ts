// Blocks that go from one Page to another over the wire: they are in one of the two at
// any time, and never in both or neither.

import { randomUUID } from "node:crypto";
import type { Page, PageSnapshot } from "@loom/contract";
import { linkNode, pagesLinkedIn, readPage } from "@loom/pages";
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
const pageOf = async (id: string) =>
  (await now<Page[]>(await loom.client.page.list())).find((each) => each.id === id);
const opened = async (pageId: string) =>
  now<PageSnapshot>(await loom.client.page.subscribe({ pageId }));
const docOf = async (pageId: string) => readPage((await opened(pageId)).doc);
const says = async (pageId: string) =>
  (await docOf(pageId)).children.map(({ textContent }) => textContent);

const asJson = (steps: Transform["steps"]) =>
  steps.map((step) => step.toJSON() as { stepType: string });
const textOf = (blocks: readonly Node[]) => ({
  type: "doc",
  content: blocks.map((block) => block.toJSON() as unknown),
});

/** A Page that says this. */
async function page(title: string, ...lines: string[]): Promise<Page> {
  const made = await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title,
  });
  const { doc, version } = await opened(made.id);
  const empty = readPage(doc);
  const wanted = readPage({ type: "doc", content: lines.map(line) });
  const { steps } = new Transform(empty).replaceWith(0, empty.content.size, wanted.content);
  await loom.client.page.write({ pageId: made.id, client: "test", version, steps: asJson(steps) });
  return made;
}

const broader = (doc: Node) => new Transform(doc).insert(1, doc.type.schema.text("Broad "));

/** The last block of a Page on its way out, with what stays in its place. */
async function lastOf(pageId: string, instead: (doc: Node) => Node[] = () => []) {
  const { doc, version } = await opened(pageId);
  const text = readPage(doc);
  const block = text.lastChild!;
  const { steps } = new Transform(text).replaceWith(
    text.content.size - block.nodeSize,
    text.content.size,
    instead(text),
  );
  return { pageId, version, steps: asJson(steps), blocks: textOf([block]) };
}

test("blocks go to the end of another Page, and Undo brings them back", async () => {
  const from = await page("Beds", "Beans", "Buy a rake");
  const to = await page("Errands", "Post the letter", "");
  const { accepted, changes } = await loom.client.page.sendBlocks({
    ...(await lastOf(from.id)),
    to: { pageId: to.id },
  });
  expect(accepted).toBe(true);
  expect(await says(from.id)).toEqual(["Beans"]);
  // Before the empty line at the end, which someone may be typing in.
  expect(await says(to.id)).toEqual(["Post the letter", "Buy a rake", ""]);

  const { left } = await loom.client.database.takeBack({ changes });
  expect(left.flatMap((each) => each.left)).toEqual([]);
  expect(await says(from.id)).toEqual(["Beans", "Buy a rake"]);
  expect(await says(to.id)).toEqual(["Post the letter", ""]);
});

test("blocks become a Page inside the one they were in, with a link in their place", async () => {
  const from = await page("Beds", "Beans", "Two rows of them");
  const newPage = randomUUID();
  const sent = await lastOf(from.id, ({ type: { schema } }) => [
    schema.nodes["paragraph"]!.create(null, linkNode(schema, { kind: "page", id: newPage })),
  ]);
  const { accepted, changes } = await loom.client.page.sendBlocks({
    ...sent,
    to: { newPage, title: "Runner beans" },
  });
  expect(accepted).toBe(true);
  expect(await pageOf(newPage)).toMatchObject({ title: "Runner beans", parentId: from.id });
  expect(await says(newPage)).toEqual(["Two rows of them"]);
  expect(pagesLinkedIn(await docOf(from.id))).toEqual([newPage]);
  expect((await pageOf(from.id))!.linksTo).toEqual([newPage]);

  const { trashed } = await loom.client.database.takeBack({ changes, withPages: true });
  expect(trashed).toHaveLength(1);
  expect(await pageOf(newPage)).toBeUndefined();
  expect(await says(from.id)).toEqual(["Beans", "Two rows of them"]);
});

test("nothing goes while the text has changed since", async () => {
  const from = await page("Beds", "Beans", "Buy a rake");
  const to = await page("Errands", "Post the letter");
  const sent = await lastOf(from.id);
  const { version } = await opened(from.id);
  const { steps } = broader(await docOf(from.id));
  await loom.client.page.write({
    pageId: from.id,
    client: "other",
    version,
    steps: asJson(steps),
  });
  expect(await loom.client.page.sendBlocks({ ...sent, to: { pageId: to.id } })).toEqual({
    accepted: false,
    changes: [],
  });
  expect(await says(from.id)).toEqual(["Broad Beans", "Buy a rake"]);
  expect(await says(to.id)).toEqual(["Post the letter"]);
});

test("nothing goes where no text can be, nor from one Page to itself", async () => {
  const from = await page("Beds", "Beans", "Buy a rake");
  const place = { projectId, workspaceId: null, parentId: null };
  const tasks = await loom.client.page.create({ ...place, title: "Tasks", database: true });
  const gone = await page("Old", "Nothing");
  await loom.client.page.remove({ pageId: gone.id });
  const locked = await page("Rules", "No shoes");
  await loom.client.page.setLocked({ pageId: locked.id, locked: true });
  const send = async (to: Parameters<typeof loom.client.page.sendBlocks>[0]["to"]) =>
    loom.client.page.sendBlocks({ ...(await lastOf(from.id)), to });

  await expect(send({ pageId: tasks.id })).rejects.toThrow("A Database has no text");
  await expect(send({ pageId: gone.id })).rejects.toThrow("This Page is in the Trash");
  await expect(send({ pageId: locked.id })).rejects.toThrow("“Rules” is locked");
  await expect(send({ pageId: from.id })).rejects.toThrow("This change isn't one Loom knows.");
  await expect(
    loom.client.page.sendBlocks({
      ...(await lastOf(from.id)),
      blocks: { type: "doc", content: [{ type: "riddle" }] },
      to: { newPage: randomUUID(), title: "" },
    }),
  ).rejects.toThrow("This change isn't one Loom knows.");
  expect(await says(from.id)).toEqual(["Beans", "Buy a rake"]);
});
