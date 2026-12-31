// A Page duplicated over the wire: what the copy has, and what it names.

import { rowsIn, type Page, type PropertyType, type StoredValue } from "@loom/contract";
import { pagesLinkedIn, readPage, stepsBetween, type PageDoc } from "@loom/pages";
import { afterAll, beforeAll, expect, test } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkTo, type Block } from "../testing/written-page.ts";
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
const pages = async () => now<Page[]>(await loom.client.page.list());
/** What is in a place, from the top. */
const titlesIn = async (parentId: string | null) =>
  (await pages())
    .filter((page) => page.projectId === projectId && page.parentId === parentId)
    .toSorted((a, b) => a.position - b.position)
    .map(({ title }) => title);
const create = (parent: Page | null, title: string, database?: true) =>
  loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: parent?.id ?? null,
    title,
    ...(database ? { database } : {}),
  });
const add = async (database: Page, name: string, type: PropertyType) =>
  (await loom.client.database.addProperty({ databaseId: database.id, name, type })).property;
const fill = (row: Page, values: Record<string, StoredValue | null>) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values }] });
const windowOf = ({ id }: Pick<Page, "id">) => DatabaseWindow.open(loom, id);
const docOf = async ({ id }: Page) =>
  now<{ doc: PageDoc; version: number }>(await loom.client.page.subscribe({ pageId: id }));
async function write(page: Page, ...content: Block[]) {
  const { doc, version } = await docOf(page);
  const steps = stepsBetween(readPage(doc), readPage({ type: "doc", content }));
  const written = steps.map((step) => step.toJSON() as { stepType: string });
  await loom.client.page.write({ pageId: page.id, client: "test", version, steps: written });
}
const linked = async (page: Page) => new Set(pagesLinkedIn(readPage((await docOf(page)).doc)));
const duplicate = ({ id }: Page) => loom.client.page.duplicate({ pageId: id });

test("a Page is copied with what is inside it, right after it", async () => {
  const last = await create(null, "Last");
  const plan = await create(null, "Plan");
  const beds = await create(plan, "Beds");
  await loom.client.page.setIcon({ pageId: plan.id, icon: "🌱" });
  await loom.client.page.setWide({ pageId: plan.id, wide: true });
  await write(plan, lineOf(linkTo(beds.id), linkTo(last.id)));

  const copy = await duplicate(plan);
  expect(copy).toMatchObject({ title: "Plan (2)", icon: "🌱", wide: true });
  expect(await titlesIn(null)).toEqual(["Plan", "Plan (2)", "Last"]);
  expect(await titlesIn(copy.id)).toEqual(["Beds"]);
  const inside = (await pages()).find(({ parentId }) => parentId === copy.id)!;
  // A link to what was copied leads to the copy, any other where it did.
  expect(await linked(copy)).toEqual(new Set([inside.id, last.id]));
  expect(await linked(plan)).toEqual(new Set([beds.id, last.id]));

  expect((await duplicate(plan)).title).toBe("Plan (3)");
  expect(await titlesIn(null)).toEqual(["Plan", "Plan (3)", "Plan (2)", "Last"]);
});

test("a row keeps all its values, its Status and its days too", async () => {
  const jobs = await create(null, "Jobs", true);
  const due = await add(jobs, "Due", "date");
  const status = await add(jobs, "Status", "status");
  const done = status.options!.at(-1)!.id;
  const row = await create(jobs, "Mend the fence");
  await fill(row, { [due.id]: "2027-03-01", [status.id]: done });
  const copy = await duplicate(row);
  expect(copy).toMatchObject({ title: "Mend the fence (2)", parentId: jobs.id });
  expect((await windowOf(jobs)).values(copy.id)).toEqual({
    [due.id]: "2027-03-01",
    [status.id]: done,
  });
});

test("a Database is copied with its rows, which link to one another in the copy", async () => {
  const jobs = await create(null, "Errands", true);
  const after = await add(jobs, "After", "pages");
  await loom.client.database.changeProperty({
    databaseId: jobs.id,
    propertyId: after.id,
    linksTo: jobs.id,
  });
  const first = await create(jobs, "Buy wood");
  const second = await create(jobs, "Build the shed");
  const template = await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: jobs.id,
    title: "Errand",
    template: true,
  });
  await fill(second, { [after.id]: [first.id] });
  await fill(first, { [after.id]: [second.id] });

  const copy = await duplicate(jobs);
  expect(copy).toMatchObject({ title: "Errands (2)", database: true });
  const rows = rowsIn(await pages(), copy);
  expect(rows.map(({ title }) => title).toSorted()).toEqual(["Build the shed", "Buy wood"]);
  const named = (title: string) => rows.find((row) => row.title === title)!;
  const window = await windowOf(copy);
  const [property] = window.setup!.properties;
  expect(property).toMatchObject({ name: "After", linksTo: copy.id });
  expect(property!.id).not.toBe(after.id);
  expect(window.values(named("Build the shed").id)[property!.id]).toEqual([named("Buy wood").id]);
  expect(window.values(named("Buy wood").id)[property!.id]).toEqual([named("Build the shed").id]);

  // A Template is one again, for the same Database.
  const another = await duplicate(template);
  expect(another).toMatchObject({ template: another.id, parentId: jobs.id });
});

test("none comes of a Page in the Trash", async () => {
  const page = await create(null, "Old");
  await loom.client.page.remove({ pageId: page.id });
  await expect(duplicate(page)).rejects.toThrow("Trash");
});
