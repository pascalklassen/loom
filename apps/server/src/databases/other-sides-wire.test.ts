// The other side of a link over the wire: a Property that shows which rows link to a Page,
// and through which those get and lose their links, though they alone hold them.

import type { Page, RowValues, StoredValue } from "@loom/contract";
import { workedOut } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { DatabaseList, databaseOf, rowIn } from "../testing/linked-databases.ts";
import { momentAt } from "../today.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let list: DatabaseList;
beforeAll(async () => {
  server = await spawnServer([]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Yard" })).id;
  list = await DatabaseList.open(loom);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

type Home = Awaited<ReturnType<typeof databaseOf>>;

const pagesNow = async (): Promise<Page[]> => {
  const first = await (await loom.client.page.list()).next();
  if (first.done || first.value.type !== "snapshot") throw new Error("No Pages");
  return first.value.data;
};

/** What a row shows, as a window works it out from what the rows of these Databases hold. */
async function shows(home: Home, row: Page, of: readonly Home[]): Promise<RowValues> {
  const windows = new Map(
    await Promise.all(of.map(async ({ id }) => [id, await DatabaseWindow.open(loom, id)] as const)),
  );
  const pages = await pagesNow();
  const { valuesOf } = workedOut({
    id: home.id,
    name: "",
    setup: windows.get(home.id)!.setup!,
    others: list.all.filter(({ id }) => id !== home.id),
    valuesOf: (page, databaseId) => windows.get(databaseId)!.values(page),
    pages: () => pages,
    today: "2026-12-31",
    momentAt,
  });
  return { ...valuesOf(row.id) };
}

const give = (row: Page, values: Record<string, StoredValue | null>) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values }] });

/** Notes that link to Topics, which show them back. */
async function notesAndTopics({ single = false } = {}) {
  const { client } = loom;
  const topics = await databaseOf(loom, projectId, "Topics", []);
  const notes = await databaseOf(loom, projectId, "Notes", [
    { name: "Topic", type: "pages", linksTo: topics.id, ...(single ? { single: true } : {}) },
  ]);
  const topic = notes.ids["Topic"]!;
  const { views } = (await DatabaseWindow.open(loom, topics.id)).setup!;
  const { property } = await client.database.addProperty({
    databaseId: topics.id,
    type: "pages",
    mirrors: topic,
    view: views[0]!.id,
  });
  await vi.waitFor(() => expect(list.property(topics.id, property.name)).toBeDefined());
  const both = [notes, topics];
  const linksFrom = async (row: Page) => (await shows(notes, row, both))[topic];
  const linksTo = async (row: Page) => (await shows(topics, row, both))[property.id];
  const names = async (home: Home) =>
    (await DatabaseWindow.open(loom, home.id))
      .setup!.properties.filter(({ deleted }) => !deleted)
      .map(({ name }) => name);
  return { topics, notes, topic, other: property, linksFrom, linksTo, names };
}

test("The other side is called after its Database, and gives rows there their links", async () => {
  const { topics, notes, topic, other, linksFrom, linksTo } = await notesAndTopics();
  expect(other).toMatchObject({ name: "Notes", mirrors: topic, linksTo: notes.id });
  const light = await rowIn(loom, projectId, topics, "Light");
  const wind = await rowIn(loom, projectId, topics, "Wind");
  const one = await rowIn(loom, projectId, notes, "One", { Topic: [wind.id] });
  const two = await rowIn(loom, projectId, notes, "Two");
  expect(await linksTo(wind)).toEqual([one.id]);

  // What one had before stays, and the row itself holds nothing.
  const { changes } = await give(light, { [other.id]: [one.id, two.id] });
  expect(await linksFrom(one)).toEqual([wind.id, light.id]);
  expect(await linksTo(light)).toEqual([one.id, two.id]);
  const window = await DatabaseWindow.open(loom, topics.id);
  expect(window.values(light.id)).toEqual({});

  await give(light, { [other.id]: [two.id] });
  expect(await linksFrom(one)).toEqual([wind.id]);
  await give(light, { [other.id]: null });
  expect(await linksTo(light)).toBeUndefined();
  expect(await linksFrom(two)).toBeUndefined();
  // The same again changes nothing.
  expect((await give(light, { [other.id]: null })).changes).toEqual([]);
  expect(changes).toHaveLength(2);
});

test("One act through the other side is taken back as one", async () => {
  const { topics, notes, other, linksFrom, linksTo } = await notesAndTopics();
  const light = await rowIn(loom, projectId, topics, "Light");
  const one = await rowIn(loom, projectId, notes, "One");
  const two = await rowIn(loom, projectId, notes, "Two");
  const { changes } = await give(light, { [other.id]: [one.id, two.id] });
  await loom.client.database.takeBack({ changes });
  expect(await linksTo(light)).toBeUndefined();
  expect(await linksFrom(one)).toBeUndefined();
});

test("A row that links to one Page at most leaves the one it had", async () => {
  const { topics, notes, other, linksFrom, linksTo } = await notesAndTopics({ single: true });
  const light = await rowIn(loom, projectId, topics, "Light");
  const wind = await rowIn(loom, projectId, topics, "Wind");
  const one = await rowIn(loom, projectId, notes, "One", { Topic: [wind.id] });
  await give(light, { [other.id]: [one.id] });
  expect(await linksFrom(one)).toEqual([light.id]);
  expect(await linksTo(wind)).toBeUndefined();
});

test("A new row comes with the links it is given for the other side", async () => {
  const { topics, notes, other, linksFrom, linksTo } = await notesAndTopics();
  const one = await rowIn(loom, projectId, notes, "One");
  topics.ids["Notes"] = other.id;
  const light = await rowIn(loom, projectId, topics, "Light", { Notes: [one.id] });
  expect(await linksTo(light)).toEqual([one.id]);
  expect(await linksFrom(one)).toEqual([light.id]);
});

test("Only rows of that Database can link here, and no Page but a row can be linked to", async () => {
  const { topics, other } = await notesAndTopics();
  const light = await rowIn(loom, projectId, topics, "Light");
  const wind = await rowIn(loom, projectId, topics, "Wind");
  await expect(give(light, { [other.id]: [wind.id] })).rejects.toThrow("Database");
});

test("What can't have another side is refused, and so are limits of its own", async () => {
  const { client } = loom;
  const { topics, notes, topic, other } = await notesAndTopics();
  const add = (databaseId: string, mirrors: string) =>
    client.database.addProperty({ databaseId, type: "pages", mirrors });
  await expect(add(topics.id, topic)).rejects.toThrow("“Notes” shows the other side");
  // It links to Topics, not to these, and the other side of an other side is the link.
  await expect(add(notes.id, topic)).rejects.toThrow("leads to this Database alone");
  await expect(add(notes.id, other.id)).rejects.toThrow("leads to this Database alone");
  const change = (databaseId: string, propertyId: string, to: object) =>
    client.database.changeProperty({ databaseId, propertyId, ...to });
  await expect(change(topics.id, other.id, { single: true })).rejects.toThrow("other side");
  await expect(change(topics.id, other.id, { linksTo: null })).rejects.toThrow("other side");
  await expect(change(notes.id, topic, { linksTo: null })).rejects.toThrow("“Notes”");
  // The link itself can still be to one Page at most.
  await change(notes.id, topic, { single: true });
});

test("Both sides go into the Trash and come back together, and one goes alone", async () => {
  const { client } = loom;
  const { topics, notes, topic, other, linksTo, names } = await notesAndTopics();
  const light = await rowIn(loom, projectId, topics, "Light");
  const one = await rowIn(loom, projectId, notes, "One", { Topic: [light.id] });
  const { changes } = await client.database.removeProperty({
    databaseId: notes.id,
    propertyId: topic,
  });
  expect([await names(notes), await names(topics)]).toEqual([[], []]);
  await client.trash.restore({ id: topic });
  expect([await names(notes), await names(topics)]).toEqual([["Topic"], ["Notes"]]);
  expect(await linksTo(light)).toEqual([one.id]);

  // An Undo after that, and a link brought back by its other side.
  await client.database.removeProperty({ databaseId: notes.id, propertyId: topic });
  await client.trash.restore({ id: other.id });
  expect([await names(notes), await names(topics)]).toEqual([["Topic"], ["Notes"]]);
  expect(changes).toHaveLength(2);

  await client.database.removeProperty({ databaseId: topics.id, propertyId: other.id });
  expect([await names(notes), await names(topics)]).toEqual([["Topic"], []]);
  // One that was gone before stays there.
  await rowIn(loom, projectId, topics, "Wind");
  const { property: extra } = await client.database.addProperty({
    databaseId: topics.id,
    type: "text",
  });
  await client.database.removeProperty({ databaseId: topics.id, propertyId: extra.id });
  await client.database.removeProperty({ databaseId: notes.id, propertyId: topic });
  await client.trash.restore({ id: topic });
  expect(await names(topics)).toEqual([]);
});

test("A link deleted for good takes its other side along", async () => {
  const { client } = loom;
  const { topics, notes, topic, other } = await notesAndTopics();
  await client.database.removeProperty({ databaseId: notes.id, propertyId: topic });
  await client.trash.deleteForGood({ ids: [topic] });
  await expect(client.trash.restore({ id: other.id })).rejects.toThrow("Trash");
  expect((await DatabaseWindow.open(loom, topics.id)).setup!.properties).toEqual([]);
  expect((await DatabaseWindow.open(loom, topics.id)).setup!.views[0]!.shown).toEqual([]);
});

test("An Undo leaves a link there that someone shows the other side of", async () => {
  const { client } = loom;
  const topics = await databaseOf(loom, projectId, "Topics", []);
  const notes = await databaseOf(loom, projectId, "Notes", []);
  const added = await client.database.addProperty({
    databaseId: notes.id,
    name: "Topic",
    type: "pages",
    linksTo: topics.id,
  });
  await client.database.addProperty({
    databaseId: topics.id,
    type: "pages",
    mirrors: added.property.id,
  });
  const { left } = await client.database.takeBack({ changes: added.changes });
  expect(left[0]!.left).toEqual([{ what: "property", property: "Topic" }]);
});

test("Rows of one Database show both sides of what links them", async () => {
  const { client } = loom;
  const steps = await databaseOf(loom, projectId, "Steps", []);
  const { property: after } = await client.database.addProperty({
    databaseId: steps.id,
    name: "After",
    type: "pages",
    linksTo: steps.id,
  });
  const { property: before } = await client.database.addProperty({
    databaseId: steps.id,
    name: "Before",
    type: "pages",
    mirrors: after.id,
  });
  await vi.waitFor(() => expect(list.property(steps.id, "Before")).toBeDefined());
  const dig = await rowIn(loom, projectId, steps, "Dig");
  const sow = await rowIn(loom, projectId, steps, "Sow");
  await give(dig, { [before.id]: [sow.id] });
  expect(await shows(steps, sow, [steps])).toEqual({
    [after.id]: [dig.id],
    [before.id]: undefined,
  });
  expect((await shows(steps, dig, [steps]))[before.id]).toEqual([sow.id]);
  // A copy has both sides of its own.
  const copy = await client.page.duplicate({ pageId: steps.id });
  const { setup } = await DatabaseWindow.open(loom, copy.id);
  const [its, theirs] = setup!.properties;
  expect(theirs).toMatchObject({ mirrors: its!.id, linksTo: copy.id });
  expect(its!.id).not.toBe(after.id);
});

test("A copy without the Database that links has a plain Property for its rows", async () => {
  const { topics, notes } = await notesAndTopics();
  const copy = await loom.client.page.duplicate({ pageId: topics.id });
  const { setup } = await DatabaseWindow.open(loom, copy.id);
  expect(setup!.properties).toEqual([
    expect.not.objectContaining({ mirrors: expect.anything() as unknown }),
  ]);
  expect(setup!.properties[0]).toMatchObject({ type: "pages", linksTo: notes.id });
});
