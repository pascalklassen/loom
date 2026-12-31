// Choices, Tags, a Status and links to Pages over the wire: the person sets them up
// and fills them in, and what a row holds follows. What Claude does with them is in
// src/tools/change-database-wire.test.ts.

import type { Option, Page, PropertyType, StoredValue } from "@loom/contract";
import { optionsOf } from "@loom/databases";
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
  projectId = (await loom.client.project.add({ name: "Boats" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function pages(): Promise<Page[]> {
  for await (const { type, data } of await loom.client.page.list()) {
    if (type === "snapshot") return data;
  }
  throw new Error("The stream ended");
}
const place = (parentId: string | null = null) => ({ projectId, workspaceId: null, parentId });
const databaseCalled = (title: string) =>
  loom.client.page.create({ ...place(), title, database: true });

const namedIn = (options: readonly Option[], id: unknown) =>
  options.find((each) => each.id === id)?.name ?? id;

/** A Database with one Property, some rows, and a window on it. */
async function databaseWith(name: string, type: PropertyType, titles: readonly string[] = []) {
  const { client } = loom;
  const database = await databaseCalled("Work");
  const rows: Page[] = [];
  for (const title of titles) {
    rows.push(await client.page.create({ ...place(database.id), title }));
  }
  const window = await DatabaseWindow.open(loom, database.id);
  const { property, changes } = await client.database.addProperty({
    databaseId: database.id,
    name,
    type,
  });
  await vi.waitFor(() => expect(window.names).toEqual([name]));
  const of = { databaseId: database.id, propertyId: property.id };
  const now = () => window.setup!.properties[0]!;
  return {
    database,
    rows,
    window,
    of,
    changes,
    now,
    /** The names of its values, in order. */
    names: () => optionsOf(now()).map((option) => option.name),
    idOf: (option: string) => optionsOf(now()).find((each) => each.name === option)!.id,
    add: async (option: string, more: { part?: "todo" | "doing" | "done"; row?: string } = {}) =>
      client.database.addOption({ ...of, name: option, ...more }),
    fill: (row: Page, value: StoredValue | null) =>
      client.database.setValues({ rows: [{ page: row.id, values: { [property.id]: value } }] }),
    /** What a row holds, by the names of the values. */
    held: (row: { id: string }) => {
      const value = window.holds(row)[name];
      const { options = [] } = now();
      if (Array.isArray(value)) return value.map((id) => namedIn(options, id));
      return value === undefined ? null : namedIn(options, value);
    },
  };
}

test("a Choice's values are added, renamed, put in order, and no two share a name", async () => {
  const { client } = loom;
  const { of, names, add, idOf, window } = await databaseWith("Shelf", "choice");
  expect(names()).toEqual([]);
  for (const name of [" To  read ", "Reading", "Read"]) await add(name);
  await vi.waitFor(() => expect(names()).toEqual(["To read", "Reading", "Read"]));
  // The one that is there already is the one that is meant.
  const again = await add("reading");
  expect(again).toMatchObject({ changes: [], option: { name: "Reading" } });

  const change = (name: string, to: object) =>
    client.database.changeOption({ ...of, optionId: idOf(name), ...to });
  await expect(change("Read", { name: "to read" })).rejects.toThrow(
    "There is already a value called “To read”.",
  );
  await change("Read", { name: "Done with" });
  await change("Reading", { before: idOf("To read") });
  await vi.waitFor(() => expect(names()).toEqual(["Reading", "To read", "Done with"]));
  await change("Reading", { before: null });
  await vi.waitFor(() => expect(names()).toEqual(["To read", "Done with", "Reading"]));
  await expect(change("Reading", { part: "done" })).rejects.toThrow("Only a status has a part.");
  await expect(add("New", { part: "done" })).rejects.toThrow("no other value has one");
  // Nothing of all this was about a row.
  expect(window.deltas.flatMap(({ rows = [] }) => rows)).toEqual([]);
});

test("a value of a Choice gets a colour, which Undo takes off again, and a status has none", async () => {
  const { client } = loom;
  const { of, add, idOf, now } = await databaseWith("Wood", "choice");
  await add("Oak");
  await vi.waitFor(() => expect(optionsOf(now())).toHaveLength(1));
  const colour = () => optionsOf(now())[0]!.colour;
  const give = (to: "green" | "red" | null) =>
    client.database.changeOption({ ...of, optionId: idOf("Oak"), colour: to });
  await give("green");
  const { changes } = await give("red");
  await vi.waitFor(() => expect(colour()).toBe("red"));
  expect((await give("red")).changes).toEqual([]);
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(colour()).toBe("green"));
  await give(null);
  await vi.waitFor(() => expect(colour()).toBeUndefined());

  const status = await databaseWith("State", "status");
  await expect(
    client.database.changeOption({ ...status.of, optionId: status.idOf("Done"), colour: "red" }),
  ).rejects.toThrow("A status has the color of its part.");
});

test("a row gets a value that is new in one step, which is taken back as one", async () => {
  const { client } = loom;
  const { rows, names, add, held, window } = await databaseWith("Labels", "tags", ["Hull"]);
  const row = rows[0]!;
  await add("Oak", { row: row.id });
  const { changes } = await add("Tar", { row: row.id });
  await vi.waitFor(() => expect(held(row)).toEqual(["Oak", "Tar"]));
  expect(window.deltas).toHaveLength(3);
  const back = await client.database.takeBack({ changes });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(names()).toEqual(["Oak"]));
  expect(held(row)).toEqual(["Oak"]);
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(held(row)).toEqual(["Oak", "Tar"]));
});

test("a value that is deleted goes from its rows, and Undo brings it back to them", async () => {
  const { client } = loom;
  const { rows, of, names, add, fill, held, idOf, window } = await databaseWith("Labels", "tags", [
    "Hull",
    "Mast",
    "Oars",
  ]);
  const [hull, mast, oars] = rows as [Page, Page, Page];
  for (const name of ["Oak", "Ash"]) await add(name);
  await vi.waitFor(() => expect(names()).toEqual(["Oak", "Ash"]));
  const [oak, ash] = [idOf("Oak"), idOf("Ash")];
  await fill(hull, [ash, oak]);
  await fill(mast, [oak]);
  await fill(oars, [ash]);
  await vi.waitFor(() => expect(held(oars)).toEqual(["Ash"]));
  const before = window.deltas.length;
  const removed = await client.database.removeOption({ ...of, optionId: oak });
  expect(removed).toMatchObject({ rows: 2, to: null });
  await vi.waitFor(() => expect(names()).toEqual(["Ash"]));
  expect(rows.map(held)).toEqual([["Ash"], null, ["Ash"]]);
  expect(window.deltas).toHaveLength(before + 1);
  await expect(fill(hull, [oak])).rejects.toThrow("no such value anymore");

  await fill(mast, [ash]);
  expect(await client.database.takeBack({ changes: removed.changes })).toMatchObject({
    left: [{ page: mast.id, left: [{ what: "value", property: "Labels" }] }],
  });
  await vi.waitFor(() => expect(names()).toEqual(["Oak", "Ash"]));
  expect(rows.map(held)).toEqual([["Ash", "Oak"], ["Ash"], ["Ash"]]);
});

test("a value someone else gave to a row stays when its making is undone", async () => {
  const { client } = loom;
  const { rows, names, add, fill, database } = await databaseWith("Shelf", "choice", ["Hull"]);
  const { changes, option } = await add("Lent");
  await fill(rows[0]!, option.id);
  expect(await client.database.takeBack({ changes })).toEqual({
    trashed: [],
    changes: [],
    left: [{ page: database.id, left: [{ what: "option", property: "Shelf", option: "Lent" }] }],
  });
  await vi.waitFor(() => expect(names()).toEqual(["Lent"]));
});

test("a Database that gets a Status makes Tasks of its rows, and has only one", async () => {
  const { client } = loom;
  const { rows, database, names, held, now, window, changes } = await databaseWith(
    "State",
    "status",
    ["Hull", "Mast"],
  );
  expect(names()).toEqual(["To do", "In progress", "Done"]);
  expect(optionsOf(now()).map(({ part }) => part)).toEqual(["todo", "doing", "done"]);
  expect(rows.map(held)).toEqual(["To do", "To do"]);
  expect(window.deltas).toHaveLength(1);
  await expect(
    client.database.addProperty({ databaseId: database.id, name: "Other", type: "status" }),
  ).rejects.toThrow("A Database has only one Status");
  // Taken back, nothing of it is left.
  expect((await client.database.takeBack({ changes })).left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual([]));
});

test("each part of a Status keeps one, and Tasks move on to the first left when theirs is deleted", async () => {
  const { client } = loom;
  const { rows, of, names, add, held, idOf, fill } = await databaseWith("State", "status", [
    "Hull",
    "Mast",
  ]);
  const [hull] = rows as [Page, Page];
  await expect(add("Blocked")).rejects.toThrow("A status needs a part");
  await add("Blocked", { part: "doing" });
  await add("Later", { part: "todo" });
  const all = ["To do", "Later", "In progress", "Blocked", "Done"];
  await vi.waitFor(() => expect(names()).toEqual(all));
  const call = (name: string) => ({ ...of, optionId: idOf(name) });
  const keeps = "Each part of a Status keeps at least one.";
  await expect(client.database.removeOption(call("Done"))).rejects.toThrow(keeps);
  await expect(client.database.changeOption({ ...call("Done"), part: "todo" })).rejects.toThrow(
    keeps,
  );
  // To another part it goes last, or where it is told to.
  await client.database.changeOption({ ...call("Later"), part: "done", before: idOf("Done") });
  await vi.waitFor(() =>
    expect(names()).toEqual(["To do", "In progress", "Blocked", "Later", "Done"]),
  );
  await fill(hull, idOf("Blocked"));
  const inProgress = idOf("In progress");
  expect(await client.database.removeOption(call("Blocked"))).toMatchObject({
    rows: 1,
    to: inProgress,
  });
  await vi.waitFor(() => expect(rows.map(held)).toEqual(["In progress", "To do"]));
  // It can't be emptied either.
  await fill(hull, null);
  await vi.waitFor(() => expect(held(hull)).toBe("To do"));
});

test("a row that is new, moved in or restored has a status", async () => {
  const { client } = loom;
  const { database, rows, of, held, idOf, add, fill, names } = await databaseWith(
    "State",
    "status",
    ["Hull"],
  );
  const [hull] = rows as [Page];
  const made = await client.page.create({ ...place(database.id), title: "Keel" });
  await vi.waitFor(() => expect(held(made)).toBe("To do"));

  const note = await writtenPage(loom, { projectId }, "Sails");
  await client.page.move({ pageId: note.id, to: { in: place(database.id) } });
  await vi.waitFor(() => expect(held(note)).toBe("To do"));
  // One that comes back has the status it had.
  await fill(note, idOf("Done"));
  await client.page.move({ pageId: note.id, to: { in: place() } });
  await client.page.move({ pageId: note.id, to: { in: place(database.id) } });
  await vi.waitFor(() => expect(held(note)).toBe("Done"));

  await add("Blocked", { part: "doing", row: hull.id });
  await vi.waitFor(() => expect(names()).toContain("Blocked"));
  await client.page.remove({ pageId: hull.id });
  await client.database.removeOption({ ...of, optionId: idOf("Blocked") });
  await client.trash.restore({ id: hull.id });
  await vi.waitFor(() => expect(held(hull)).toBe("In progress"));
});

const linked = async (page: { id: string }) =>
  (await pages()).filter(({ linksTo }) => linksTo.includes(page.id)).map(({ title }) => title);

test("a Pages Property links, beside what the text links to", async () => {
  const { client } = loom;
  const { rows, fill, held, changes, now } = await databaseWith("About", "pages", ["Hull"]);
  const [hull] = rows as [Page];
  const tar = await writtenPage(loom, { projectId }, "Tar");
  const oak = await writtenPage(loom, { projectId }, "Oak");
  await fill(hull, [tar.id, oak.id, tar.id]);
  await vi.waitFor(() => expect(held(hull)).toEqual([tar.id, oak.id]));
  expect(await linked(tar)).toEqual(["Hull"]);
  // Its text links there too: the link stays for as long as one of them does.
  const step = {
    stepType: "replace",
    from: 1,
    to: 1,
    slice: { content: [{ type: "pageLink", attrs: { id: tar.id } }] },
  };
  await client.page.write({ pageId: hull.id, client: "test", version: 0, steps: [step] });
  await fill(hull, [oak.id]);
  expect(await linked(tar)).toEqual(["Hull"]);
  const away = { stepType: "replace", from: 1, to: 2 };
  await client.page.write({ pageId: hull.id, client: "test", version: 1, steps: [away] });
  expect(await linked(tar)).toEqual([]);
  expect(await linked(oak)).toEqual(["Hull"]);

  // Moved out it shows no links, nor while its Property is away.
  await client.page.move({ pageId: hull.id, to: { in: place() } });
  expect(await linked(oak)).toEqual([]);
  await client.page.move({ pageId: hull.id, to: { in: place(hull.parentId) } });
  expect(await linked(oak)).toEqual(["Hull"]);
  expect((await client.database.takeBack({ changes })).left).toEqual([
    { page: hull.parentId, left: [{ what: "property", property: "About" }] },
  ]);
  expect(now().name).toBe("About");

  // What a row links to is found by its name, also by its new one.
  await client.page.update({ pageId: oak.id, client: "test", title: "Bog oak" });
  const { results } = await client.search.find({ text: "bog", projectId: null, recent: [] });
  expect(results.map(({ id }) => id)).toEqual([oak.id, hull.id]);

  // Of one that was deleted the link stays, and no new one leads there.
  await client.page.remove({ pageId: oak.id });
  await fill(hull, [tar.id, oak.id]);
  await fill(hull, [tar.id]);
  await expect(fill(hull, [oak.id])).rejects.toThrow("One of these Pages isn't there anymore.");
});

test("a Pages Property is limited once every link that is there fits", async () => {
  const { client } = loom;
  const { rows, of, fill, now } = await databaseWith("Spec", "pages", ["Hull", "Mast"]);
  const [hull, mast] = rows as [Page, Page];
  const specs = await databaseCalled("Specs");
  const row = (title: string) => client.page.create({ ...place(specs.id), title });
  const [keel, sail] = [await row("Keel"), await row("Sail")];
  const note = await writtenPage(loom, { projectId }, "Note");
  await fill(hull, [note.id]);
  await fill(mast, [keel.id, sail.id]);
  const limit = (to: { linksTo?: string | null; single?: boolean }) =>
    client.database.changeProperty({ ...of, ...to });
  await expect(limit({ linksTo: specs.id })).rejects.toThrow(
    "Couldn't limit it to Specs: 1 row links to other Pages.",
  );
  await expect(limit({ single: true })).rejects.toThrow(
    "Couldn't limit it to one Page: 1 row links to several.",
  );
  await expect(limit({ linksTo: note.id })).rejects.toThrow("no such Database");
  await fill(hull, [keel.id]);
  await fill(mast, [sail.id]);
  const { changes } = await limit({ linksTo: specs.id, single: true });
  await vi.waitFor(() => expect(now()).toMatchObject({ linksTo: specs.id, single: true }));
  await expect(fill(hull, [note.id])).rejects.toThrow("only to the rows of one Database");
  await expect(fill(hull, [keel.id, sail.id])).rejects.toThrow("one Page at most");
  await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(now()).not.toHaveProperty("linksTo"));
  await fill(hull, [note.id, keel.id]);
});

test("a row that comes back with more links than its Property takes by now can let go of them one by one", async () => {
  const { client } = loom;
  const { rows, of, fill, window } = await databaseWith("Spec", "pages", ["Hull"]);
  const [hull] = rows as [Page];
  const [a, b, c, d] = [
    await writtenPage(loom, { projectId }, "Keel"),
    await writtenPage(loom, { projectId }, "Sail"),
    await writtenPage(loom, { projectId }, "Tar"),
    await writtenPage(loom, { projectId }, "Rope"),
  ];
  await fill(hull, [a.id, b.id, c.id]);
  await client.page.remove({ pageId: hull.id });
  await client.database.changeProperty({ ...of, single: true });
  await client.trash.restore({ id: hull.id });
  const links = (...these: Page[]) =>
    vi.waitFor(() => expect(window.holds(hull)["Spec"]).toEqual(these.map(({ id }) => id)));
  await links(a, b, c);
  await expect(fill(hull, [a.id, b.id, d.id])).rejects.toThrow("one Page at most");
  await fill(hull, [a.id, c.id]);
  await links(a, c);
  await expect(fill(hull, [a.id, b.id])).rejects.toThrow("one Page at most");
  await fill(hull, [d.id]);
  await links(d);
});

test("a renamed value is found by its new name", async () => {
  const { client } = loom;
  const { rows, of, add, idOf, names } = await databaseWith("Shelf", "choice", ["Hull"]);
  await add("Zinnober", { row: rows[0]!.id });
  await vi.waitFor(() => expect(names()).toEqual(["Zinnober"]));
  const found = async (words: string) =>
    (await client.search.find({ text: words, projectId: null, recent: [] })).results.map(
      ({ id }) => id,
    );
  expect(await found("zinnober")).toEqual([rows[0]!.id]);
  await client.database.changeOption({ ...of, optionId: idOf("Zinnober"), name: "Karmesin" });
  expect(await found("zinnober")).toEqual([]);
  expect(await found("karmesin")).toEqual([rows[0]!.id]);
});

test("a web address is kept as it opens, and nothing else is one", async () => {
  const { rows, fill, held } = await databaseWith("Shop", "web", ["Hull"]);
  await fill(rows[0]!, "example.com/tar");
  await vi.waitFor(() => expect(held(rows[0]!)).toBe("https://example.com/tar"));
  await expect(fill(rows[0]!, "javascript:alert(1)")).rejects.toThrow(
    "This doesn't fit a Property of the type Web address.",
  );
});

test("a row that outlives its Database holds nothing any more, so it links nowhere", async () => {
  const { client } = loom;
  const { database, rows, fill } = await databaseWith("About", "pages", ["Hull"]);
  const [hull] = rows as [Page];
  const shelf = await client.database.addProperty({
    databaseId: database.id,
    name: "Shelf",
    type: "text",
  });
  const tar = await writtenPage(loom, { projectId }, "Tar");
  await fill(hull, [tar.id]);
  await client.database.setValues({
    rows: [{ page: hull.id, values: { [shelf.property.id]: "Quadrant" } }],
  });
  await client.page.remove({ pageId: hull.id });
  await client.page.remove({ pageId: database.id });
  await client.trash.deleteForGood({ ids: [database.id] });
  await client.trash.restore({ id: hull.id });
  expect(await linked(tar)).toEqual([]);
  const { results } = await client.search.find({ text: "quadrant", projectId: null, recent: [] });
  expect(results).toEqual([]);
});

test("Undo of a deleted value passes over a row that is in the Trash, and says so", async () => {
  const { client } = loom;
  const { rows, of, names, add, held, idOf } = await databaseWith("Shelf", "choice", [
    "Hull",
    "Mast",
  ]);
  const [hull, mast] = rows as [Page, Page];
  for (const row of rows) await add("Lent", { row: row.id });
  await vi.waitFor(() => expect(names()).toEqual(["Lent"]));
  const { changes } = await client.database.removeOption({ ...of, optionId: idOf("Lent") });
  await client.page.remove({ pageId: mast.id });
  expect((await client.database.takeBack({ changes })).left).toEqual([
    { page: mast.id, left: [{ what: "trash" }] },
  ]);
  await vi.waitFor(() => expect(names()).toEqual(["Lent"]));
  expect(held(hull)).toBe("Lent");
});

test("a Property goes again with the values it was given, also in a row someone else made", async () => {
  const { client } = loom;
  const { database, changes, fill, window } = await databaseWith("Shelf", "text");
  const row = await client.page.create({ ...place(database.id), title: "Hull" });
  const filled = await fill(row, "Top");
  const back = await client.database.takeBack({ changes: [...changes, ...filled.changes] });
  expect(back.left).toEqual([]);
  await vi.waitFor(() => expect(window.names).toEqual([]));
});
