// A plain table that becomes a Database, over the wire: the rows are there and a View stands in
// the table's place, both at once, and one Undo brings the table back. What becomes of the
// columns is worked out in `@loom/databases` (imports.test.ts).

import type { LiveEvent, Page, PageSnapshot } from "@loom/contract";
import { readPage, viewIn } from "@loom/pages";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line, writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async () => now<Page[]>(await loom.client.page.list());
const opened = async (pageId: string) =>
  now<PageSnapshot>(
    (await loom.client.page.subscribe({ pageId })) as AsyncIterable<
      LiveEvent<PageSnapshot, unknown>
    >,
  );

const row = (type: string, cells: string[]) => ({
  type: "tableRow",
  content: cells.map((words) => ({ type, content: [line(words)] })),
});
const table = (names: string[], ...rows: string[][]): Block => ({
  type: "table",
  content: [row("tableHeader", names), ...rows.map((cells) => row("tableCell", cells))],
});
const heading: Block = {
  type: "heading",
  attrs: { level: 1 },
  content: [{ type: "text", text: "Beds" }],
};
const beds = table(["Bed", "Size"], ["North", "4"], ["South", "2"]);

test("a table becomes a Database with a View in its place, and Undo brings it back", async () => {
  const page = await writtenPage(loom, { projectId }, "Garden plan", [
    "Over",
    heading,
    beds,
    "Under",
  ]);
  const { doc, version } = await opened(page.id);
  const before = readPage(doc);
  const at = before.child(0).nodeSize + before.child(1).nodeSize;
  const { accepted, changes, title } = await loom.client.database.fromTable({
    pageId: page.id,
    version,
    at,
  });
  expect({ accepted, title }).toEqual({ accepted: true, title: "Beds" });

  const database = (await pages()).find(({ parentId }) => parentId === page.id)!;
  expect(database).toMatchObject({ title: "Beds", database: true });
  const text = readPage((await opened(page.id)).doc);
  expect(text.children.map(({ type }) => type.name)).toEqual([
    "paragraph",
    "heading",
    "view",
    "paragraph",
  ]);
  const window = await DatabaseWindow.open(loom, database.id);
  const setup = window.setup!;
  const [size] = setup.properties;
  expect(setup.titleName).toBe("Bed");
  expect(size).toMatchObject({ name: "Size", type: "number" });
  expect(viewIn(text.child(2))).toMatchObject({ database: database.id, shown: [size!.id] });
  const rows = (await pages())
    .filter(({ parentId }) => parentId === database.id)
    .toSorted((a, b) => a.position - b.position);
  expect(rows.map((each) => [each.title, window.values(each.id)])).toEqual([
    ["North", { [size!.id]: 4 }],
    ["South", { [size!.id]: 2 }],
  ]);

  const back = await loom.client.database.takeBack({ changes, withPages: true });
  expect(back.left).toEqual([]);
  expect(back.trashed).toHaveLength(1);
  await vi.waitFor(async () =>
    expect((await pages()).some(({ id }) => id === database.id)).toBe(false),
  );
  expect(readPage((await opened(page.id)).doc).eq(before)).toBe(true);
});

test("nothing is made while the text has changed since, or where no table is", async () => {
  const page = await writtenPage(loom, { projectId }, "Plan", [beds]);
  const { version } = await opened(page.id);
  const asked = { pageId: page.id, version: version + 1, at: 0 };
  expect(await loom.client.database.fromTable(asked)).toMatchObject({ accepted: false });
  const nowhere = loom.client.database.fromTable({ ...asked, version, at: 5000 });
  await expect(nowhere).rejects.toMatchObject({ code: "BAD_REQUEST" });
  expect((await pages()).some(({ parentId }) => parentId === page.id)).toBe(false);
});

test("one with names alone is a Database without rows, called as its Page", async () => {
  const page = await writtenPage(loom, { projectId }, "Tools", [
    table(["Tool", "Where"], ["", ""]),
  ]);
  const { version } = await opened(page.id);
  const made = await loom.client.database.fromTable({ pageId: page.id, version, at: 0 });
  expect(made).toMatchObject({ accepted: true, title: "Tools" });
  const database = (await pages()).find(({ parentId }) => parentId === page.id)!;
  const { setup } = await DatabaseWindow.open(loom, database.id);
  expect(setup!.titleName).toBe("Tool");
  expect(setup!.properties.map(({ name }) => name)).toEqual(["Where"]);
});
