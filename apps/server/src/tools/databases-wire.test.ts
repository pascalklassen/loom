// Databases and Claude, over the wire: the fake agent makes them and their rows,
// reads, finds and changes what they hold, and a turn is undone
// (docs/adr/0007-agents-see-one-project.md, docs/adr/0008-pages-live-in-looms-database.md).

import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { rowsIn, type LoomToolName, type Page, type StoredValue } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
/** What to delete at the end. */
const folders: string[] = [];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 11, 28, 9) });
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A Project with a chat in it. */
async function chatIn(name: string) {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  const { id: projectId } = await loom.client.project.add({ path, name });
  return { projectId, chat: await AgentChat.start(loom, projectId) };
}
async function pages(): Promise<Page[]> {
  for await (const { type, data } of await loom.client.page.list()) {
    if (type === "snapshot") return data;
  }
  throw new Error("The stream ended");
}

const books = [
  { title: "Piranesi", values: { Author: "Susanna Clarke", Pages: 272, Read: true } },
  { title: "The Dispossessed", values: { Author: "Le Guin", Pages: "341", Due: "5 Jan" } },
  { title: "Ulysses", values: { Author: "Joyce", Pages: 1200.5, Read: "no", Due: "2026-12-01" } },
  { title: "Untold" },
];

/** A Database that Claude made and filled in, with a window on it. */
async function library(name: string) {
  const { projectId, chat } = await chatIn(name);
  const made = await did(chat, "create", {
    pages: [
      {
        title: "Books",
        icon: "📚",
        database: {
          properties: [
            { name: "Author", type: "text" },
            { name: "Pages", type: "number" },
            { name: "Read", type: "checkbox" },
            { name: "Due", type: "date" },
          ],
        },
      },
    ],
  });
  const database = made.pages![0]!;
  const filled = await did(chat, "create", {
    pages: books.map((book) => ({ ...book, in: `/pages/${database.id}` })),
  });
  const rows = rowsIn(await pages(), database);
  const window = await DatabaseWindow.open(loom, database.id);
  const idOf = (property: string) => window.setup!.properties.find((p) => p.name === property)!.id;
  /** The person changes values, by the names of the Properties. */
  const person = (row: Pick<Page, "id">, values: Record<string, StoredValue | null>) =>
    loom.client.database.setValues({
      rows: [
        {
          page: row.id,
          values: Object.fromEntries(
            Object.entries(values).map(([property, value]) => [idOf(property), value]),
          ),
        },
      ],
    });
  return { projectId, chat, made, filled, database, rows, window, person };
}

test("Claude makes a Database and its rows, and the chat is told what they hold", async () => {
  const { made, filled, database, rows, window } = await library("Shelf");
  expect(made.pages).toMatchObject([
    {
      title: "Books",
      change: {
        type: "created",
        in: "Shelf",
        properties: [
          { name: "Author", type: "text" },
          { name: "Pages", type: "number" },
          { name: "Read", type: "checkbox" },
          { name: "Due", type: "date" },
        ],
      },
    },
  ]);
  expect(window.setup!.views[0]!.shown).toHaveLength(4);
  expect(rows.map(({ title }) => title)).toEqual(books.map(({ title }) => title));
  expect(rows.map((row) => window.holds(row))).toEqual([
    { Author: "Susanna Clarke", Pages: 272, Read: true },
    { Author: "Le Guin", Pages: 341, Due: "2027-01-05" },
    { Author: "Joyce", Pages: 1200.5, Due: "2026-12-01" },
    {},
  ]);
  expect(filled.pages![1]).toMatchObject({
    rowOf: { id: database.id, title: "Books" },
    change: {
      in: "Shelf › Books",
      values: [
        { property: "Author", type: "text", value: "Le Guin" },
        { property: "Pages", type: "number", value: "341" },
        { property: "Due", type: "date", value: "5 Jan 2027" },
      ],
    },
  });
  expect(filled.pages![3]!.change).not.toHaveProperty("values");
});

test("Find lists every Database, those inside a row too", async () => {
  const { projectId, chat, database, rows } = await library("Attic");
  const at = { projectId, workspaceId: null };
  const notes = await loom.client.page.create({ ...at, parentId: rows[1]!.id, title: "Notes" });
  const inside = { ...at, database: true } as const;
  const tasks = await loom.client.page.create({ ...inside, parentId: notes.id, title: "Tasks" });
  const step = await loom.client.page.create({ ...at, parentId: tasks.id, title: "Step" });
  const steps = await loom.client.page.create({ ...inside, parentId: step.id, title: "Steps" });

  const listed = await did(chat, "find");
  expect(listed.text).toContain(
    [
      `- [Books](/pages/${database.id}): a Database, 4 rows`,
      `  - [Tasks](/pages/${tasks.id}): a Database, 1 row, in its row The Dispossessed › Notes`,
      `  - [Steps](/pages/${steps.id}): a Database, 0 rows, in its row The Dispossessed › Notes › Tasks › Step`,
    ].join("\n"),
  );
  // Of the rest inside a row it says nothing, as of the rows.
  expect(listed.pages!.map(({ title }) => title)).toEqual(["Books", "Tasks", "Steps"]);
});

test("Read gives a Database as a table, and a row with all its Properties", async () => {
  const { chat, database, rows, person } = await library("Desk");
  await person(rows[3]!, { Author: `A | B ${"x".repeat(300)}` });
  const table = await did(chat, "read", { page: database.id });
  expect(table.text).toContain("It is a Database with 4 rows.");
  expect(table.text).toContain(
    "Properties: Author (Text), Pages (Number), Read (Checkbox), Due (Date)",
  );
  expect(table.text).toContain(
    [
      "| Title | Author | Pages | Read | Due |",
      "| --- | --- | --- | --- | --- |",
      `| [Piranesi](/pages/${rows[0]!.id}) | Susanna Clarke | 272 | yes |  |`,
      `| [The Dispossessed](/pages/${rows[1]!.id}) | Le Guin | 341 |  | 2027-01-05 |`,
    ].join("\n"),
  );
  expect(table.text).toMatch(/\| A \\\| B x+… \|/);

  const row = await did(chat, "read", { page: rows[0]!.id });
  expect(row.text).toContain(
    "- Author (Text): Susanna Clarke\n- Pages (Number): 272\n- Read (Checkbox): yes\n- Due (Date): (empty)",
  );
  expect(row.pages).toMatchObject([{ rowOf: { id: database.id } }]);

  // Of the long text it saw only the start, so it doesn't write over it.
  const change = (values: object) => ({ edits: [{ page: rows[3]!.id, values }] });
  expect(await refused(chat, "edit", change({ Author: "B" }))).toContain("Read this Page first");
  await did(chat, "edit", change({ Pages: 3 }));
  await did(chat, "read", { page: rows[3]!.id });
  await did(chat, "edit", change({ Author: "B" }));
});

test("Claude is told of all rows at once that it hasn't read, and may then change them", async () => {
  const { projectId, rows, window } = await library("Cellar");
  const chat = await AgentChat.start(loom, projectId);
  const edits = [
    { page: rows[0]!.id, values: { Pages: 1 } },
    { page: rows[1]!.id, values: { Due: null } },
    { page: rows[3]!.id, title: "Dubliners" },
  ];
  const told = await refused(chat, "edit", { edits });
  expect(told).toContain("Nothing was changed, in no Page. You hadn't read 3 of these Pages.");
  expect(told).toContain(`[Piranesi](/pages/${rows[0]!.id}): Author: Susanna Clarke; Pages: 272`);
  expect(told).toContain("Due: 2027-01-05");
  await did(chat, "edit", { edits });
  await vi.waitFor(() => expect(window.holds(rows[0]!)).toMatchObject({ Pages: 1 }));

  // One that is about the text needs all of it.
  const passages = [{ old: "a", new: "b" }];
  const two = [rows[1]!, rows[2]!].map(({ id }) => ({ page: id, passages }));
  const toRead = await refused(chat, "edit", { edits: two });
  expect(toRead).toContain("Read these Pages first");
  for (const { page } of two) expect(toRead).toContain(`/pages/${page}`);
});

test("Claude is told how a Database is set up that it hasn't read, and may then change it", async () => {
  const { projectId, database, window } = await library("Annex");
  const chat = await AgentChat.start(loom, projectId);
  const change = { database: database.id, change: [{ property: "Pages", name: "Length" }] };
  const told = await refused(chat, "change_database", change);
  expect(told).toContain("You hadn't read this Database.");
  expect(told).toContain("Author (Text), Pages (Number)");
  await did(chat, "change_database", change);
  await vi.waitFor(() =>
    expect(window.setup!.properties.map(({ name }) => name)).toContain("Length"),
  );
});

test("a call with a word that Loom doesn't know changes nothing", async () => {
  const { chat, database, rows, window } = await library("Kiosk");
  await did(chat, "read", { page: database.id });
  const before = structuredClone(window.setup);
  const slip = {
    database: database.id,
    change: [{ property: "Pages", nmae: "Length", name: "L" }],
  };
  expect(await refused(chat, "change_database", slip)).toContain(
    "Nothing was changed. This call isn't right:\n- change[0]: There is no parameter `nmae` here.",
  );
  const edits = [{ page: rows[0]!.id, title: "Other", value: { Pages: 1 } }];
  expect(await refused(chat, "edit", { edits })).toContain("no parameter `value` here");
  expect(window.setup).toEqual(before);
  expect((await pages()).find(({ id }) => id === rows[0]!.id)!.title).toBe("Piranesi");
});

test("Find picks rows by what they hold, and lists a Database without its rows", async () => {
  const { projectId, chat, database, rows } = await library("Hall");
  await writtenPage(loom, { projectId, parentId: rows[0]!.id }, "Notes on tides");
  const found = async (...where: object[]) => {
    const { pages: all } = await did(chat, "find", { in: database.id, where });
    return all!.map(({ title }) => title);
  };
  expect(await found({ property: "pages", from: 300 })).toEqual(["The Dispossessed", "Ulysses"]);
  expect(await found({ property: "Pages", from: 300, to: 400 })).toEqual(["The Dispossessed"]);
  expect(await found({ property: "Due", to: "today" })).toEqual(["Ulysses"]);
  expect(await found({ property: "Due", is: null })).toEqual(["Piranesi", "Untold"]);
  expect(await found({ property: "Read", is: true })).toEqual(["Piranesi"]);
  expect(await found({ property: "Read", not: true }, { property: "Author", not: null })).toEqual([
    "The Dispossessed",
    "Ulysses",
  ]);
  expect(await found({ property: "Author", is: "le guin" })).toEqual(["The Dispossessed"]);
  expect(await found({ property: "Pages", is: 5 })).toEqual([]);

  const line = await did(chat, "find", { in: database.id, words: "guin" });
  expect(line.text).toContain(
    `- [The Dispossessed](/pages/${rows[1]!.id}) (Author: Le Guin; Pages: 341; Due: 2027-01-05)`,
  );
  // What it found it knows, and may change.
  await did(chat, "edit", { edits: [{ page: rows[1]!.id, values: { Pages: 340 } }] });

  const all = await did(chat, "find");
  expect(all.text).toContain(`- [Books](/pages/${database.id}): a Database, 4 rows`);
  expect(all.pages!.map(({ title }) => title)).toEqual(["Books"]);
  const inside = await did(chat, "find", { in: database.id });
  expect(inside.pages!.map(({ title }) => title)).toEqual([
    ...books.slice(0, 1).map(({ title }) => title),
    "Notes on tides",
    ...books.slice(1).map(({ title }) => title),
  ]);

  const where = (condition: object, page: Pick<Page, "id"> = database) => ({
    in: page.id,
    where: [condition],
  });
  const unknown = await refused(chat, "find", where({ property: "Color", is: "red" }));
  expect(unknown).toContain("- Author (Text)\n- Pages (Number)");
  expect(unknown).not.toContain("Color");
  expect(await refused(chat, "find", where({ property: "Author", from: "A" }))).toContain(
    "for a Number, a Date or an ID",
  );
  expect(await refused(chat, "find", where({ property: "Due", is: "soon" }))).toContain(
    "This isn't a date.",
  );
  expect(await refused(chat, "find", where({ property: "Due" }))).toContain("Say what");
  // An empty bound would leave no row out.
  for (const empty of [
    { property: "Due", from: "" },
    { property: "Pages", to: " " },
    { property: "Pages", from: 300, to: "" },
  ]) {
    expect(await refused(chat, "find", where(empty))).toContain("`from` and `to` need");
  }
  expect(await refused(chat, "find", where({ property: "Due" }, rows[0]))).toContain("a Database");
});

const edits = (row: Pick<Page, "id">, values: object) => ({ page: row.id, values });
const make = (page: object) => ({ pages: [{ title: "New", ...page }] });
const property = (name: string) => ({ name, type: "text" });

test("Edit changes values it knows, all or none, and none the person changed since", async () => {
  const { projectId, chat, database, rows, window, person } = await library("Attic");
  const edited = await did(chat, "edit", {
    edits: [
      edits(rows[0]!, { Pages: "1,250", Due: "tomorrow", Read: null, Author: "Susanna Clarke" }),
      { ...edits(rows[3]!, { Author: "Nobody" }), title: "Told" },
    ],
  });
  expect(edited.pages![0]).toMatchObject({
    rowOf: { id: database.id, title: "Books" },
    change: {
      type: "edited",
      passages: [],
      values: [
        { property: "Pages", type: "number", from: "272", to: "1.250" },
        { property: "Due", type: "date", from: "", to: "29 Dec 2026" },
        { property: "Read", type: "checkbox", from: "Yes", to: "" },
      ],
    },
  });
  await vi.waitFor(() =>
    expect(window.holds(rows[0]!)).toEqual({
      Author: "Susanna Clarke",
      Pages: 1250,
      Due: "2026-12-29",
    }),
  );
  // One call, one delta.
  expect(window.deltas).toHaveLength(1);

  await person(rows[1]!, { Pages: 99 });
  const both = { edits: [edits(rows[2]!, { Pages: 1 }), edits(rows[1]!, { Pages: 340 })] };
  expect(await refused(chat, "edit", both)).toContain("changed since you read it");
  expect(window.holds(rows[2]!)).toMatchObject({ Pages: 1200.5 });
  // Another value of that row is still as it was read.
  await did(chat, "edit", { edits: [edits(rows[1]!, { Author: "Ursula K. Le Guin" })] });
  await did(chat, "read", { page: rows[1]!.id });
  await did(chat, "edit", { edits: [edits(rows[1]!, { Pages: 340 })] });

  const odd = { edits: [edits(rows[2]!, { Pages: "many" })] };
  expect(await refused(chat, "edit", odd)).toMatch(
    /which is a Number: This isn't a number\.\n<page-content-.*>\nPages\n/,
  );
  expect(await refused(chat, "edit", { edits: [edits(database, { Pages: 1 })] })).toContain(
    "Only a row",
  );
  const text = { edits: [{ page: database.id, passages: [{ new: "Read these." }] }] };
  expect(await refused(chat, "edit", text)).toContain("A Database has no text of its own");

  expect(await refused(chat, "create", make({ values: { Pages: 1 } }))).toContain("Only a row");
  const twice = { database: { properties: [property("A"), property("a ")] } };
  expect(await refused(chat, "create", make(twice))).toContain("Property 2 can't be called that");
  const said = { database: { properties: [] }, text: "Hello" };
  expect(await refused(chat, "create", make(said))).toContain("no text of its own");
  expect((await pages()).filter((page) => page.projectId === projectId)).toHaveLength(5);
});

const create = (...made: object[]): [LoomToolName, unknown] => ["create", { pages: made }];
const undo = async (chat: AgentChat, turn: string, again = false) =>
  (await loom.client.session.undoTurn({ sessionId: chat.id, turn, again })).pages;

test("Undo gives rows their values back, but for those the person changed since", async () => {
  const { chat, rows, window, person } = await library("Cabin");
  const [first, second] = [rows[0]!, rows[1]!];
  const { turn } = await turnOf(chat, [
    "edit",
    {
      edits: [
        { page: first.id, values: { Pages: 5, Read: null } },
        { page: second.id, values: { Pages: 6, Author: "Ursula" } },
      ],
    },
  ]);
  await person(second, { Pages: 7 });
  const undone = await undo(chat, turn);
  expect(undone.map(({ left }) => left)).toEqual([[], [{ what: "value", property: "Pages" }]]);
  await vi.waitFor(() => {
    expect(window.holds(first)).toMatchObject({ Pages: 272, Read: true });
    expect(window.holds(second)).toMatchObject({ Pages: 7, Author: "Le Guin" });
  });
  await undo(chat, turn, true);
  await vi.waitFor(() => {
    expect(window.holds(first)).toEqual({ Author: "Susanna Clarke", Pages: 5 });
    expect(window.holds(second)).toMatchObject({ Pages: 7, Author: "Ursula" });
  });
});

test("Undo of a Database and its rows puts them into the Trash, unless the person filled one in", async () => {
  const { chat } = await chatIn("Loft");
  const { turn, made } = await turnOf(
    chat,
    create({ title: "Films", database: { properties: [{ name: "Year", type: "number" }] } }),
  );
  const films = made[0]!;
  const rows = await turnOf(
    chat,
    create(
      { title: "Alien", in: films.id, values: { Year: 1979 } },
      { title: "Heat", in: films.id, values: { Year: 1995 } },
    ),
  );
  const window = await DatabaseWindow.open(loom, films.id);
  const [year] = window.setup!.properties;
  await loom.client.database.setValues({
    rows: [{ page: rows.made[1]!.id, values: { [year!.id]: 1996 } }],
  });
  const undone = await undo(chat, rows.turn);
  expect(undone).toMatchObject([
    { title: "Alien", left: [] },
    { title: "Heat", left: [{ what: "page" }] },
  ]);
  expect(rowsIn(await pages(), films).map(({ title }) => title)).toEqual(["Heat"]);
  await undo(chat, rows.turn, true);
  expect(rowsIn(await pages(), films)).toHaveLength(2);
  expect(window.holds(rows.made[0]!)).toEqual({ Year: 1979 });

  const [stays] = await undo(chat, turn);
  expect(stays!.left).toEqual([{ what: "holds" }]);
});

test("a turn is one Version of a row, with what the person filled in meanwhile", async () => {
  const { chat, rows, person } = await library("Barn");
  const { client } = loom;
  const row = rows[0]!;
  const call = (values: object) => `loom edit ${JSON.stringify({ edits: [edits(row, values)] })}`;
  const goOn = await chat.upToAsking(
    [call({ Pages: 1 }), "shell ls", call({ Read: null })].join("\n"),
  );
  await person(row, { Author: "Clarke" });
  await goOn();
  const [newest, ...before] = await client.page.versions({ pageId: row.id });
  expect(newest).toMatchObject({ by: { kind: "session" }, reason: { type: "together" } });
  expect(before).toHaveLength(1);
  expect(
    Object.values(
      (await client.page.version({ pageId: row.id, versionId: newest!.id })).content.values!,
    ).toSorted(),
  ).toEqual([1, "Clarke"]);
});

/** What each Version of a row held, newest first, by the names of its Database's Properties. */
async function heldBy(row: Pick<Page, "id">, named: Record<string, string>) {
  const { client } = loom;
  const held = [];
  for (const { id } of await client.page.versions({ pageId: row.id })) {
    const { content } = await client.page.version({ pageId: row.id, versionId: id });
    const values = Object.entries(content.values ?? {});
    held.push(Object.fromEntries(values.map(([of, value]) => [named[of], value])));
  }
  return held;
}
/** The person changes a title. */
const retitle = (page: Pick<Page, "id">, title: string) =>
  loom.client.page.update({ pageId: page.id, title, client: "window" });
const namedIn = ({ setup }: DatabaseWindow) =>
  Object.fromEntries(setup!.properties.map(({ id, name }) => [id, name]));

test("a row's Version keeps what it held, also when the row was moved before the next one", async () => {
  const { projectId, database, rows, window } = await library("Annex");
  const row = rows[1]!;
  const named = namedIn(window);
  const values = window.holds(row);
  const to = (parentId: string | null) =>
    loom.client.page.move({
      pageId: row.id,
      to: { in: { projectId, workspaceId: null, parentId } },
    });
  await to(null);
  // The newest one is the Page as it is now.
  expect(await heldBy(row, named)).toEqual([{}]);
  await retitle(row, "Lent out");
  expect(await heldBy(row, named)).toEqual([{}, values]);

  // Back in, it holds them again; when it was outside, it didn't.
  await to(database.id);
  expect(await heldBy(row, named)).toEqual([values, values]);
  await server.setClock(new Date(2026, 11, 28, 11));
  await retitle(row, "Back again");
  expect(await heldBy(row, named)).toEqual([values, {}, values]);
});

test("a row's Version keeps the value of a Property whose making was undone since", async () => {
  const { chat, database, window } = await library("Store");
  const { client } = loom;
  await did(chat, "read", { page: database.id });
  const { turn, made } = await turnOf(
    chat,
    ["change_database", { database: database.id, add: [{ name: "Shelf", type: "text" }] }],
    ["create", { pages: [{ title: "Emma", in: database.id, values: { Shelf: "Top" } }] }],
  );
  await vi.waitFor(() => expect(Object.values(namedIn(window))).toContain("Shelf"));
  const named = namedIn(window);
  const emma = made.find(({ title }) => title === "Emma")!;
  const [undone] = (
    await client.session.undoTurn({
      sessionId: chat.id,
      turn,
      again: false,
      pageIds: [database.id],
    })
  ).pages;
  expect(undone).toMatchObject({ id: database.id, left: [] });
  await vi.waitFor(() => expect(Object.values(namedIn(window))).not.toContain("Shelf"));
  expect(await heldBy(emma, named)).toEqual([{}]);
  await retitle(emma, "Persuasion");
  expect(await heldBy(emma, named)).toEqual([{}, { Shelf: "Top" }]);
});

test("a row's Version keeps what it held, also once its Database is deleted for good", async () => {
  const { database, rows, window } = await library("Kiosk");
  const { client } = loom;
  const row = rows[1]!;
  const named = namedIn(window);
  const values = window.holds(row);
  await client.page.remove({ pageId: row.id });
  await client.page.remove({ pageId: database.id });
  await client.trash.deleteForGood({ ids: [database.id] });
  await client.trash.restore({ id: row.id });
  await retitle(row, "Alone");
  expect(await heldBy(row, named)).toEqual([{}, values]);
});
