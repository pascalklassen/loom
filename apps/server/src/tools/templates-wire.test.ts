// Templates over Loom's own tools: Claude finds them, makes Pages from them, changes them
// and says which one every new row starts from, as the person can. That it copies nothing
// it may not see is in find-and-read-wire.test.ts.

import { isTemplate, type Page, type PropertyType, type StoredValue } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let projectId: string;
let tasks: Page;
let bug: Page;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "House" })).id;
  chat = await AgentChat.start(loom, projectId);
  const { client } = loom;
  const place = { projectId, workspaceId: null };
  tasks = await client.page.create({ ...place, parentId: null, title: "Tasks", database: true });
  await add("Status", "status");
  const size = await add("Size", "number");
  const row = await writtenPage(loom, { projectId, parentId: tasks.id }, "Bug", ["What happens?"]);
  await fill(row, { [size.id]: 3 });
  await client.page.create({ ...place, parentId: row.id, title: "Steps" });
  bug = await client.page.saveAsTemplate({ pageId: row.id });
  await client.page.remove({ pageId: row.id });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const add = async (name: string, type: PropertyType) =>
  (await loom.client.database.addProperty({ databaseId: tasks.id, name, type })).property;
const fill = (row: Page, values: Record<string, StoredValue | null>) =>
  loom.client.database.setValues({ rows: [{ page: row.id, values }] });
async function allPages(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  return [];
}
const pageOf = async (id: string) => (await allPages()).find((page) => page.id === id);

test("find marks Templates and counts no row with them, and read says what they are for", async () => {
  const listed = await did(chat, "find");
  expect(listed.text).toContain("](/pages/" + tasks.id + "): a Database, 0 rows, 1 Template");
  expect((await did(chat, "find", { in: tasks.id })).text).toContain(
    `[Bug](/pages/${bug.id}), a Template (Size: 3)`,
  );
  const found = await did(chat, "find", { words: "happens" });
  expect(found.text).toContain(`[Bug](/pages/${bug.id}), a Template, in House › Tasks`);
  // For the chat it is a Page by itself, and no row.
  expect(found.pages).toEqual([{ id: bug.id, title: "Bug" }]);
  expect((await did(chat, "find", { words: "steps" })).text).toContain(", in a Template, in House");
  const where = [{ property: "Size", is: 3 }];
  expect((await did(chat, "find", { in: tasks.id, where })).pages).toEqual([]);

  const database = await did(chat, "read", { page: tasks.id });
  expect(database.text).toContain("It is a Database with 0 rows.");
  expect(database.text).toContain(`Templates: [Bug](/pages/${bug.id})`);
  expect((await did(chat, "read", { page: bug.id })).text).toContain("It is a Template: new Pages");
});

test("create makes a row from a Template, which it has to read before it changes that", async () => {
  const made = await did(chat, "create", {
    pages: [
      { title: "Door sticks", in: tasks.id, from: bug.id },
      { title: "Lamp is out", in: tasks.id, from: bug.id, text: "It hums.", values: { Size: 1 } },
    ],
  });
  expect(made.text).toContain(`, from the Template [Bug](/pages/${bug.id})`);
  const [door, lamp] = made.pages!;
  expect(door!.change).toMatchObject({ type: "created", from: "Bug" });
  expect(JSON.stringify(door!.change)).toContain("What happens?");
  const passages = [{ old: "What happens?", new: "It sticks." }];
  expect(await refused(chat, "edit", { edits: [{ page: door!.id, passages }] })).toContain(
    "Read this Page first.",
  );
  const read = await did(chat, "read", { page: door!.id });
  expect(read.text).toContain("What happens?");
  expect(read.text).toContain("Size (Number): 3");
  expect(read.text).toContain("1 Page is inside it");
  await did(chat, "edit", { edits: [{ page: door!.id, passages }] });
  // What it gives takes the place of the Template's.
  const lampRead = await did(chat, "read", { page: lamp!.id });
  expect(lampRead.text).toContain("It hums.");
  expect(lampRead.text).not.toContain("What happens?");
  expect(lampRead.text).toContain("Size (Number): 1");
  expect(await refused(chat, "create", { pages: [{ title: "No", from: tasks.id }] })).toContain(
    "`from` is the address of a Template",
  );
});

test("it makes a Template and changes one, and says which every new row starts from", async () => {
  const { made } = await turnOf(chat, [
    "create",
    { pages: [{ title: "Chore", in: tasks.id, template: true, text: "Which room?" }] },
  ]);
  const [chore] = made;
  expect(chore!.change).toMatchObject({ type: "created", template: true });
  expect(isTemplate((await pageOf(chore!.id))!)).toBe(true);
  // Nobody gave it a status, and it may be without one again.
  const edit = (values: Record<string, unknown>) =>
    did(chat, "edit", { edits: [{ page: chore!.id, values }] });
  await edit({ Status: "To do" });
  await edit({ Status: null });

  await did(chat, "read", { page: tasks.id });
  const marked = await did(chat, "change_database", {
    database: tasks.id,
    newRowsFrom: chore!.id,
  });
  expect(marked.pages![0]!.change).toEqual({
    type: "setup",
    did: ["Every new row starts from the Template “Chore”"],
  });
  expect(marked.text).toContain(`[Chore](/pages/${chore!.id}) (for every new row)`);
  const [row, plain] = (
    await did(chat, "create", {
      pages: [
        { title: "Sweep", in: tasks.id },
        { title: "Nothing", in: tasks.id, from: null },
      ],
    })
  ).pages!;
  expect((await did(chat, "read", { page: row!.id })).text).toContain("Which room?");
  expect((await did(chat, "read", { page: plain!.id })).text).toContain("(It has no text yet.)");
  expect(
    await refused(chat, "change_database", { database: tasks.id, newRowsFrom: row!.id }),
  ).toContain("There's no such Template in this Database any more.");
});

test("a turn that made a Page from a Template and set one up is undone whole", async () => {
  await did(chat, "read", { page: tasks.id });
  const { turn, made } = await turnOf(
    chat,
    ["create", { pages: [{ title: "Leaky tap", in: tasks.id, from: bug.id }] }],
    ["change_database", { database: tasks.id, newRowsFrom: bug.id }],
  );
  const window = await DatabaseWindow.open(loom, tasks.id);
  expect(window.setup!.everyTemplate).toBe(bug.id);
  const [row] = made;
  const steps = async () => (await allPages()).filter(({ parentId }) => parentId === row!.id);
  expect(await steps()).toHaveLength(1);
  const undo = (again: boolean) =>
    loom.client.session.undoTurn({ sessionId: chat.id, turn, again });
  await undo(false);
  expect(await pageOf(row!.id)).toBeUndefined();
  expect(await steps()).toEqual([]);
  expect((await DatabaseWindow.open(loom, tasks.id)).setup!.everyTemplate).not.toBe(bug.id);
  await undo(true);
  expect(await pageOf(row!.id)).toMatchObject({ title: "Leaky tap" });
  expect(await steps()).toHaveLength(1);
  expect((await DatabaseWindow.open(loom, tasks.id)).setup!.everyTemplate).toBe(bug.id);

  // What the person wrote in one of the Pages that came along keeps the row there.
  const [inside] = await steps();
  await loom.client.page.update({ pageId: inside!.id, client: "test", title: "My steps" });
  await undo(false);
  expect(await pageOf(row!.id)).toBeDefined();
  expect(await steps()).toMatchObject([{ title: "My steps" }]);
});

test("a row that the person made from the turn's Template stays when that is undone", async () => {
  const { turn, made } = await turnOf(chat, [
    "create",
    { pages: [{ title: "Paint", in: tasks.id, template: true, text: "Which colour?" }] },
  ]);
  const { client } = loom;
  const row = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: tasks.id,
    from: made[0]!.id,
  });
  await client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(await pageOf(made[0]!.id)).toBeUndefined();
  expect(await pageOf(row.id)).toBeDefined();
  expect((await did(chat, "read", { page: row.id })).text).toContain("Which colour?");
});

test("it doesn't change what every new row starts from once the person has", async () => {
  await did(chat, "read", { page: tasks.id });
  await loom.client.database.setEveryTemplate({ databaseId: tasks.id, template: null });
  const call = { database: tasks.id, newRowsFrom: bug.id };
  expect(await refused(chat, "change_database", call)).toContain("changed since you read it");
  await did(chat, "read", { page: tasks.id });
  await did(chat, "change_database", call);
});

test("create makes a Database from one of Loom's own Templates, by its name, and Claude can fill it", async () => {
  const made = await did(chat, "create", {
    pages: [
      { title: "Errands", in: "project", from: "Tasks" },
      { title: "Books of 2027", in: "project", from: "reading list", icon: "📚" },
      { title: "Diary", in: "project", from: "Daily notes" },
    ],
  });
  const [errands, books, diary] = made.pages!;
  expect(await pageOf(errands!.id)).toMatchObject({ title: "Errands", icon: "📋", database: true });
  expect(await pageOf(books!.id)).toMatchObject({ title: "Books of 2027", icon: "📚" });
  expect(await pageOf(diary!.id)).toMatchObject({ icon: "🌤️", database: true });
  expect(errands!.change).toMatchObject({
    type: "created",
    from: "Tasks",
    properties: [
      { name: "Status", type: "status" },
      { name: "Due", type: "date" },
    ],
  });
  // The answer says what it takes to make rows, and to change it, without a read in between.
  expect(made.text).toContain("Status (Status; todo: To do; doing: In progress; done: Done)");
  expect(made.text).toContain("Due (Date; the due date)");
  await did(chat, "create", {
    pages: [
      { title: "Buy nails", in: errands!.id, values: { Status: "In progress", Due: "2026-12-30" } },
      { title: "Return the ladder", in: errands!.id },
    ],
  });
  expect((await did(chat, "read", { page: errands!.id })).text).toMatch(
    /Buy nails.*In progress \| 2026-12-30[^]*Return the ladder.*To do/,
  );
  await did(chat, "change_database", {
    database: books!.id,
    add: [{ name: "Pages", type: "number" }],
  });
});

test("create says of another Database for daily notes that Today doesn't use it", async () => {
  const { client } = loom;
  const kept = await client.dailyNotes.keepIn({ projectId });
  const diary = { title: "Second diary", in: "project", from: "Daily notes" };
  const second = await did(chat, "create", { pages: [diary] });
  expect(second.text).toContain("“Today” doesn't put its notes in this one.");
  // One that does keep them needs no word of it.
  await client.page.remove({ pageId: kept.id });
  const third = await did(chat, "create", { pages: [diary] });
  expect(third.text).not.toContain("“Today”");
});

const notMade = (page: Record<string, unknown>) =>
  refused(chat, "create", { pages: [{ title: "No", in: "project", ...page }] });

test("of Loom's own Templates it can only say where, how it is called and its icon", async () => {
  expect(await notMade({ from: "Tasks", text: "What to do" })).toContain("has no text of its own");
  expect(await notMade({ from: "Tasks", database: { properties: [] } })).toContain(
    "leave `database` out",
  );
  expect(await notMade({ from: "Chores" })).toContain("“Tasks”, “Daily notes” or “Reading list”");
});

test("a name always means Loom's own, whatever the person called theirs, which goes by its address", async () => {
  const { client } = loom;
  const place = { projectId, workspaceId: null, parentId: null };
  const theirs = await client.page.create({ ...place, title: "Tasks", template: true });
  const made = await did(chat, "create", {
    pages: [
      { title: "Loom's", in: "project", from: "Tasks" },
      { title: "Theirs", in: "project", from: theirs.id },
    ],
  });
  expect(await pageOf(made.pages![0]!.id)).toMatchObject({ database: true });
  expect(made.text).toContain("from Loom's own Template “Tasks”");
  expect(await pageOf(made.pages![1]!.id)).toMatchObject({ database: false });
  await client.page.remove({ pageId: theirs.id });
});

/** The name of the Date that says when its Tasks are due. */
async function dueIn(databaseId: string) {
  const { setup } = await DatabaseWindow.open(loom, databaseId);
  return setup!.properties.find(({ id }) => id === setup!.dueDate)?.name;
}

test("the due date of Loom's Tasks is there again after Undo and Redo, and in what is made from a copy", async () => {
  const { client } = loom;
  const { turn, made } = await turnOf(chat, [
    "create",
    { pages: [{ title: "Move house", in: "project", from: "Tasks" }] },
  ]);
  const { id } = made[0]!;
  const undo = (again: boolean) => client.session.undoTurn({ sessionId: chat.id, turn, again });
  await undo(false);
  expect(await pageOf(id)).toBeUndefined();
  await undo(true);
  expect(await dueIn(id)).toBe("Due");

  const template = await client.page.saveAsTemplate({ pageId: id });
  const place = { projectId, workspaceId: null, parentId: null };
  const copy = await client.page.create({ ...place, title: "Next move", from: template.id });
  expect(await dueIn(copy.id)).toBe("Due");
  // What the person did with it since stays, with the Database.
  const row = await client.page.create({ ...place, parentId: id, title: "Boxes" });
  await undo(false);
  expect(await pageOf(row.id)).toBeDefined();
  expect(await pageOf(id)).toBeDefined();
  expect(await dueIn(id)).toBe("Due");
});

test("a Template's title with braces is told as what it takes, and what in it means nothing", async () => {
  const title = "Fix {Size}: {Colour}";
  const { pages: asked } = await did(chat, "create", {
    pages: [{ title, in: tasks.id, template: true }],
  });
  const [made] = asked!;
  const told = `Its title takes {Size} from each new row. {Colour} stays as it is written: There's no Property called “Colour”.`;
  expect((await did(chat, "read", { page: made!.id })).text).toContain(told);
  const { text } = await did(chat, "edit", { edits: [{ page: made!.id, title: "Fix {Size}" }] });
  expect(text).toContain("Its title takes {Size} from each new row.");
  const row = { title: "", in: tasks.id, from: made!.id, values: { Size: 3 } };
  const { pages: rows } = await did(chat, "create", { pages: [row] });
  expect(rows![0]!.title).toBe("Fix 3");
});
