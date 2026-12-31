// Databases over the wire: the person makes one, sets it up and fills in its
// rows in one window, and another sees it. What Claude does with them is in
// src/tools/databases-wire.test.ts.

import {
  rowsIn,
  type OpenedVersion,
  type Page,
  type PropertyType,
  type StoredValue,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeAll(async () => {
  server = await spawnServer();
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Library" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** The first event of a live stream: what is there now. */
async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async () => now<Page[]>(await loom.client.page.list());
const pageOf = async (id: string) => (await pages()).find((page) => page.id === id);

const open = ({ id }: Page) => DatabaseWindow.open(loom, id);
const newDatabase = (title: string) =>
  loom.client.page.create({ projectId, workspaceId: null, parentId: null, title, database: true });
const newRow = (database: Page, title: string, values: Record<string, StoredValue> = {}) =>
  loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: database.id,
    title,
    values,
  });
const add = async (database: Page, name: string, type: PropertyType) =>
  (await loom.client.database.addProperty({ databaseId: database.id, name, type })).property;
const fill = (row: Page, values: Record<string, StoredValue | null>) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values }] });
const newest = async (page: Page): Promise<OpenedVersion> => {
  const [version] = await loom.client.page.versions({ pageId: page.id });
  return loom.client.page.version({ pageId: page.id, versionId: version!.id });
};

test("a new Database is a Page with one table and only its title, and its Pages are rows", async () => {
  const books = await newDatabase("Books");
  expect(books.database).toBe(true);
  const window = await open(books);
  expect(window.setup).toMatchObject({
    properties: [],
    views: [{ name: "Table", layout: "table", shown: [] }],
  });

  const second = await newRow(books, "Piranesi");
  const first = await newRow(books, "The Dispossessed");
  expect(rowsIn(await pages(), books).map(({ id }) => id)).toEqual([first.id, second.id]);
  expect(await pageOf(first.id)).toMatchObject({ database: false, parentId: books.id });
});

test("a Property that links to one row of a Database is added in one act", async () => {
  const books = await newDatabase("Books");
  const window = await open(books);
  const { client } = loom;
  const addParent = (linksTo: string) =>
    client.database.addProperty({
      databaseId: books.id,
      name: "Parent",
      type: "pages",
      linksTo,
      single: true,
    });
  const { property, changes } = await addParent(books.id);
  expect(property).toMatchObject({ name: "Parent", linksTo: books.id, single: true });
  await vi.waitFor(() => expect(window.setup!.properties).toEqual([property]));

  // A View puts its rows under each other by it, and by no other kind.
  const [view] = window.setup!.views;
  const nest = (under: string) =>
    client.database.changeView({ databaseId: books.id, viewId: view!.id, under });
  const nested = await nest(property.id);
  await vi.waitFor(() => expect(window.setup!.views[0]!.under).toBe(property.id));
  const { property: number } = await client.database.addProperty({
    databaseId: books.id,
    type: "number",
  });
  await expect(nest(number.id)).rejects.toThrow("Number");

  // One act each, so two ways back.
  await client.database.takeBack({ changes: nested.changes });
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.names).toEqual(["Number"]));
  const row = await newRow(books, "Piranesi");
  await expect(addParent(row.id)).rejects.toThrow("Database");
});

test("a Property is added, shows in the View it was made in, and is renamed", async () => {
  const books = await newDatabase("Books");
  const window = await open(books);
  const [view] = window.setup!.views;
  const { client } = loom;
  const { property: author } = await client.database.addProperty({
    databaseId: books.id,
    name: " Author ",
    type: "text",
    view: view!.id,
  });
  // Without a name it is called after its type.
  const { property: number } = await client.database.addProperty({
    databaseId: books.id,
    type: "number",
  });
  await client.database.addProperty({ databaseId: books.id, type: "number" });
  await vi.waitFor(() => expect(window.names).toEqual(["Author", "Number", "Number 2"]));
  expect(window.setup!.views[0]!.shown).toEqual([author.id]);
  // Each act was told at once.
  expect(window.deltas).toHaveLength(3);

  const renamed = { databaseId: books.id, propertyId: number.id, name: "Pages" };
  await client.database.changeProperty(renamed);
  await vi.waitFor(() => expect(window.names).toEqual(["Author", "Pages", "Number 2"]));
  expect((await client.database.changeProperty(renamed)).changes).toEqual([]);
});

test("no two Properties share a name, whichever way they get it", async () => {
  const books = await newDatabase("Books");
  await add(books, "Author", "text");
  const pagesRead = await add(books, "Pages", "number");
  const { client } = loom;
  const refused = "There is already a Property called “Author”.";
  await expect(add(books, "author", "date")).rejects.toThrow(refused);
  await expect(add(books, "title", "text")).rejects.toThrow(
    "There is already a Property called “Title”.",
  );
  await expect(add(books, "a [b]", "text")).rejects.toThrow("A name can't hold [ ] or \".");
  const rename = (name: string) =>
    client.database.changeProperty({ databaseId: books.id, propertyId: pagesRead.id, name });
  await expect(rename("author")).rejects.toThrow(refused);
  await rename("PAGES");
  expect((await open(books)).names).toEqual(["Author", "PAGES"]);
});

test("the rows' titles get another name, which no Property shares, and Undo gives it back", async () => {
  const books = await newDatabase("Books");
  await add(books, "Author", "text");
  const window = await open(books);
  const { client } = loom;
  const rename = (name: string) => client.database.renameTitle({ databaseId: books.id, name });
  const { changes } = await rename(" Book ");
  await vi.waitFor(() => expect(window.setup!.titleName).toBe("Book"));
  expect((await rename("Book")).changes).toEqual([]);
  expect((await rename(" ")).changes).toEqual([]);

  await expect(rename("author")).rejects.toThrow("There is already a Property called “Author”.");
  await expect(rename("a [b]")).rejects.toThrow("A name can't hold [ ] or \".");
  await expect(add(books, "book", "text")).rejects.toThrow(
    "There is already a Property called “Book”.",
  );

  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.setup!.titleName).toBeUndefined());
  // Its old name may be a Property's by now, and then it keeps the one it has.
  const again = await rename("Book");
  await add(books, "Title", "text");
  const { left } = await client.database.takeBack({ changes: again.changes });
  expect(left).toEqual([{ page: books.id, left: [{ what: "name", property: "Book" }] }]);
  expect((await open(books)).setup!.titleName).toBe("Book");
});

test("a row holds values of each type, and none that doesn't fit", async () => {
  const books = await newDatabase("Books");
  const [author, length, read, due] = [
    await add(books, "Author", "text"),
    await add(books, "Pages", "number"),
    await add(books, "Read", "checkbox"),
    await add(books, "Due", "date"),
  ];
  const window = await open(books);
  const row = await newRow(books, "Piranesi", { [author.id]: " Susanna  Clarke " });
  await fill(row, { [length.id]: 272, [read.id]: true, [due.id]: "2027-01-05" });
  const all = { Author: "Susanna Clarke", Pages: 272, Read: true, Due: "2027-01-05" };
  await vi.waitFor(() => expect(window.holds(row)).toEqual(all));
  // One delta for the row, one for its three values.
  expect(window.deltas).toHaveLength(2);

  await expect(fill(row, { [length.id]: "about 300" })).rejects.toThrow(
    "This doesn't fit a Property of the type Number.",
  );
  await expect(fill(row, { [due.id]: "2027-02-30" })).rejects.toThrow(
    "This doesn't fit a Property of the type Date.",
  );
  // All or none.
  await expect(fill(row, { [author.id]: "Nobody", [read.id]: 5 })).rejects.toThrow(
    "This doesn't fit a Property of the type Checkbox.",
  );
  const other = await newDatabase("Films");
  await expect(fill(await newRow(other, "Alien"), { [length.id]: 5 })).rejects.toThrow(
    "There's no such Property in this Database anymore.",
  );
  await expect(newRow(other, "Alien", { [length.id]: 5 })).rejects.toThrow("no such Property");
  expect(rowsIn(await pages(), other)).toHaveLength(1);

  // Empty again: by null, or by taking the tick out. What is so already is no change.
  await fill(row, { [length.id]: null, [read.id]: false });
  expect((await fill(row, { [length.id]: null, [author.id]: "Susanna Clarke" })).changes).toEqual(
    [],
  );
  const left = { Author: "Susanna Clarke", Due: "2027-01-05" };
  await vi.waitFor(() => expect(window.holds(row)).toEqual(left));
  expect((await open(books)).holds(row)).toEqual(left);
});

test("a Date holds a time and an end, each written in one way", async () => {
  const trips = await newDatabase("Trips");
  const when = await add(trips, "When", "date");
  const row = await newRow(trips, "Dentist", { [when.id]: "2027-01-05T14:30" });
  const held = async () => (await open(trips)).holds(row)["When"];
  expect(await held()).toBe("2027-01-05T14:30");
  await fill(row, { [when.id]: "2027-01-05/2027-01-08" });
  expect(await held()).toBe("2027-01-05/2027-01-08");
  await fill(row, { [when.id]: "2027-01-05/2027-01-05" });
  expect(await held()).toBe("2027-01-05");
  for (const wrong of [
    "2027-01-05/2027-01-01",
    "2027-01-05T25:00",
    "2027-01-05T14:30/2027-01-06",
  ]) {
    await expect(fill(row, { [when.id]: wrong })).rejects.toThrow("the type Date");
  }
});

test("many rows changed at once are one delta", async () => {
  const books = await newDatabase("Books");
  const read = await add(books, "Read", "checkbox");
  const rows = await Promise.all(
    Array.from({ length: 30 }, (_, at) => newRow(books, `Book ${at}`)),
  );
  const window = await open(books);
  await loom.client.database.setValues({
    rows: rows.map((row) => ({ page: row.id, values: { [read.id]: true } })),
  });
  await vi.waitFor(() => expect(window.holds(rows[29]!)).toEqual({ Read: true }));
  expect(window.deltas).toHaveLength(1);
  expect(window.deltas[0]!.rows).toHaveLength(30);
});

test("two people at once: one renames a Property while the other adds one and fills in a row", async () => {
  const books = await newDatabase("Books");
  const author = await add(books, "Author", "text");
  const row = await newRow(books, "Piranesi");
  const window = await open(books);
  const other = await connectClient(server);
  await Promise.all([
    loom.client.database.changeProperty({
      databaseId: books.id,
      propertyId: author.id,
      name: "Writer",
    }),
    other.client.database.addProperty({ databaseId: books.id, name: "Pages", type: "number" }),
    other.client.database.setValues({
      rows: [{ page: row.id, values: { [author.id]: "Clarke" } }],
    }),
  ]);
  other.close();
  await vi.waitFor(() => {
    expect(window.names).toEqual(["Writer", "Pages"]);
    expect(window.holds(row)).toEqual({ Writer: "Clarke" });
  });
});

test("a row's new title is taken back as a value is, but not once it has another", async () => {
  const { client } = loom;
  const row = await newRow(await newDatabase("Books"), "Piranesi");
  const rename = (title: string) =>
    client.page.update({ pageId: row.id, client: crypto.randomUUID(), title });
  const { changeId } = await rename("Emma");
  expect(await client.database.takeBack({ changes: [changeId] })).toMatchObject({ left: [] });
  expect((await pageOf(row.id))!.title).toBe("Piranesi");

  const first = await rename("Emma");
  await rename("Persuasion");
  expect(await client.database.takeBack({ changes: [first.changeId] })).toMatchObject({
    left: [{ page: row.id, left: [{ what: "title" }] }],
  });
  expect((await pageOf(row.id))!.title).toBe("Persuasion");
});

/** The titles of its rows, in the order by hand. */
const inIt = async (database: Page) =>
  rowsIn(await pages(), database)
    .toSorted((a, b) => a.position - b.position)
    .map(({ title }) => title);

test("several rows are moved and deleted in one act each, and come back in one", async () => {
  const { client } = loom;
  const [books, read] = [await newDatabase("Books"), await newDatabase("Read")];
  const author = await add(books, "Author", "text");
  const [length, there] = [await add(books, "Pages", "number"), await add(read, "Author", "text")];
  const titles = ["Emma", "Piranesi", "Ulysses"];
  const rows = [];
  for (const title of titles) {
    rows.push(await newRow(books, title, { [author.id]: "Somebody", [length.id]: 300 }));
  }
  const pageIds = rows.map(({ id }) => id);
  const atFirst = await inIt(books);

  const to = { in: { projectId, workspaceId: null, parentId: read.id } };
  const moved = await client.page.moveSeveral({ pageIds, to });
  expect(moved.left).toEqual(["Pages"]);
  expect(await inIt(read)).toEqual(titles);
  const window = await open(read);
  expect(window.values(rows[0]!.id)).toEqual({ [there.id]: "Somebody" });
  expect(await client.database.takeBack({ changes: moved.changes })).toMatchObject({ left: [] });
  expect(await inIt(books)).toEqual(atFirst);

  // All or none.
  const gone = crypto.randomUUID();
  await expect(client.page.moveSeveral({ pageIds: [...pageIds, gone], to })).rejects.toThrow(
    "no Page",
  );
  await expect(client.page.removeSeveral({ pageIds: [...pageIds, gone] })).rejects.toThrow(
    "no Page",
  );
  expect(await inIt(books)).toEqual(atFirst);

  const { entries } = await client.page.removeSeveral({ pageIds });
  expect(await inIt(books)).toEqual([]);
  await client.database.takeBack({ changes: [], restore: entries });
  expect(await inIt(books)).toEqual(atFirst);
});

test("a Page without text becomes a Database with its Pages as rows, and a plain Page again", async () => {
  const { client } = loom;
  const page = await writtenPage(loom, { projectId }, "Books");
  const inside = await writtenPage(loom, { projectId, parentId: page.id }, "Piranesi", ["Tides"]);
  const { changes } = await client.database.make({ pageId: page.id });
  expect((await pageOf(page.id))!.database).toBe(true);
  expect(rowsIn(await pages(), page).map(({ id }) => id)).toEqual([inside.id]);
  await expect(client.database.make({ pageId: page.id })).rejects.toThrow("Database already");
  const slice = { content: [{ type: "text", text: "Rain" }] };
  const step = { stepType: "replace", from: 1, to: 1, slice };
  const type = { pageId: page.id, client: "test", version: 0, steps: [step] };
  await expect(client.page.write(type)).rejects.toThrow("A Database has no text of its own");

  const back = await client.database.takeBack({ changes });
  expect(back.left).toEqual([]);
  expect((await pageOf(page.id))!.database).toBe(false);
  await expect(open(page)).rejects.toThrow("There's no Database");
  // The way back leads forth again.
  const again = await client.database.takeBack({ changes: back.changes });
  expect((await pageOf(page.id))!.database).toBe(true);

  // With Properties it stays one, and says so.
  await add(page, "Author", "text");
  expect(await client.database.takeBack({ changes: again.changes })).toEqual({
    trashed: [],
    changes: [],
    left: [{ page: page.id, left: [{ what: "database" }] }],
  });

  const written = await writtenPage(loom, { projectId }, "Diary", ["Rain"]);
  await expect(client.database.make({ pageId: written.id })).rejects.toThrow(
    "A Database has no text of its own",
  );
});

test("one act is taken back, but for what was changed since", async () => {
  const { client } = loom;
  const books = await newDatabase("Books");
  const window = await open(books);
  const view = window.setup!.views[0]!.id;
  const author = await client.database.addProperty({
    databaseId: books.id,
    name: "Author",
    type: "text",
    view,
  });
  const length = await client.database.addProperty({
    databaseId: books.id,
    name: "Pages",
    type: "number",
    view,
  });
  const row = await newRow(books, "Piranesi");
  const [a, b] = [author.property.id, length.property.id];

  await fill(row, { [a]: "Susanna Clark" });
  const both = await fill(row, { [a]: "Susanna Clarke", [b]: 272 });
  await fill(row, { [b]: 245 });
  expect(await client.database.takeBack({ changes: both.changes })).toMatchObject({
    left: [{ page: row.id, left: [{ what: "value", property: "Pages" }] }],
  });
  await vi.waitFor(() =>
    expect(window.holds(row)).toEqual({ Author: "Susanna Clark", Pages: 245 }),
  );

  // A Property that holds something by now stays; an empty one goes, and out of the View.
  expect(await client.database.takeBack({ changes: length.changes })).toMatchObject({
    left: [{ page: books.id, left: [{ what: "property", property: "Pages" }] }],
  });
  await fill(row, { [a]: null });
  const gone = await client.database.takeBack({ changes: author.changes });
  expect(gone.left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual(["Pages"]));
  expect(window.setup!.views[0]!.shown).toEqual([b]);
  await expect(fill(row, { [a]: "Clarke" })).rejects.toThrow("no such Property");
  await client.database.takeBack({ changes: gone.changes });
  await vi.waitFor(() => expect(window.setup!.views[0]!.shown).toEqual([a, b]));
});

test("a row's Versions hold its values, and a Database's how it was set up", async () => {
  const { client } = loom;
  const books = await newDatabase("Books");
  const length = await add(books, "Pages", "number");
  const row = await newRow(books, "Piranesi", { [length.id]: 272 });
  expect((await newest(row)).content.values).toEqual({ [length.id]: 272 });
  await fill(row, { [length.id]: 245 });
  await client.database.changeProperty({
    databaseId: books.id,
    propertyId: length.id,
    name: "Length",
  });
  expect((await newest(row)).content.values).toEqual({ [length.id]: 245 });
  expect((await newest(books)).content.setup).toMatchObject({
    properties: [{ name: "Length", type: "number" }],
    views: [{ name: "Table" }],
  });
  expect((await newest(books)).content.values).toBeUndefined();
});

test("a row that is moved out keeps its values for when it comes back", async () => {
  const { client } = loom;
  const books = await newDatabase("Books");
  const author = await add(books, "Author", "text");
  const row = await newRow(books, "Piranesi", { [author.id]: "Lispector" });
  const to = (parentId: string | null) =>
    client.page.move({ pageId: row.id, to: { in: { projectId, workspaceId: null, parentId } } });
  await to(null);
  expect((await newest(row)).content.values).toBeUndefined();
  expect((await client.search.find({ text: "lispector", projectId, recent: [] })).results).toEqual(
    [],
  );
  const window = await open(books);
  expect(window.holds(row)).toEqual({});
  await to(books.id);
  await vi.waitFor(() => expect(window.holds(row)).toEqual({ Author: "Lispector" }));
});

test("a Database goes into the Trash with its rows, and comes back with their values", async () => {
  const { client } = loom;
  const books = await newDatabase("Books");
  const author = await add(books, "Author", "text");
  const row = await newRow(books, "Piranesi", { [author.id]: "Clarke" });
  await client.page.remove({ pageId: books.id });
  await expect(fill(row, { [author.id]: "Nobody" })).rejects.toThrow("in the Trash");
  await expect(add(books, "Pages", "number")).rejects.toThrow("in the Trash");
  await client.trash.restore({ id: books.id });
  expect((await open(books)).holds(row)).toEqual({ Author: "Clarke" });

  // A row alone, whose Database is gone for good meanwhile, is a plain Page.
  await client.page.remove({ pageId: row.id });
  await client.page.remove({ pageId: books.id });
  await client.trash.deleteForGood({ ids: [books.id] });
  const { page } = await client.trash.restore({ id: row.id });
  expect(page).toMatchObject({ parentId: null, title: "Piranesi" });
});

test("Search finds a row by what it holds, as it is shown and as it is typed", async () => {
  const { client } = loom;
  const books = await newDatabase("Books");
  const author = await add(books, "Author", "text");
  const length = await add(books, "Pages", "number");
  const due = await add(books, "Due", "date");
  const row = await newRow(books, "Orlando", { [author.id]: "Virginia Woolf" });
  await fill(row, { [length.id]: 1234, [due.id]: "2031-03-05" });
  const found = async (text: string) =>
    (await client.search.find({ text, projectId, recent: [] })).results
      .filter(({ id }) => id === row.id)
      .map(({ by, passage }) => [by, passage]);
  expect(await found("woolf")).toEqual([["text", "Virginia Woolf"]]);
  expect(await found("5 mar 2031")).toEqual([["text", "5 Mar 2031"]]);
  expect(await found("1.234")).toEqual([["text", "1.234"]]);
  expect(await found("1,234")).toHaveLength(1);
  expect(await found("1234")).toHaveLength(1);
  // Not by the name of a Property.
  expect(await found("author")).toEqual([]);
  await fill(row, { [author.id]: "V. Sackville" });
  expect(await found("woolf")).toEqual([]);
  expect(await found("sackville orlando")).toHaveLength(1);
});
