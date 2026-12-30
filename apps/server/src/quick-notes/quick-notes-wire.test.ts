// Quick notes over the wire: one goes to the end of the note of the day it was written,
// or into a Database as a Task, and is written once however often it is sent.

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  Page,
  Property,
  PropertyType,
  QuickNote,
  QuickValue,
  TaskDatabases,
} from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-quick-"));
  // A Monday.
  server = await spawnServer([], { dataDir, clock: new Date(2026, 11, 28, 14, 6) });
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Moving" })).id;
});
afterEach(async () => {
  loom?.close();
  await server?.stop();
  rmSync(dataDir, { recursive: true, force: true });
});

const note = (text: string, more: Partial<QuickNote> = {}): QuickNote => ({
  id: randomUUID(),
  writtenAt: new Date(2026, 11, 28, 14, 5).getTime(),
  text,
  files: [],
  task: null,
  ...more,
});

/** Sends one, which has to be written. */
async function written(sent: QuickNote): Promise<Page> {
  const answer = await loom.client.quickNote.write(sent);
  expect(answer).toMatchObject({ outcome: "written", page: {} });
  return (answer as { page: Page }).page;
}

/** Stops Loom and starts it again on the same data. */
async function restart(clock: Date): Promise<void> {
  loom.close();
  await server.stop();
  server = await spawnServer([], { dataDir, clock });
  loom = await connectClient(server);
}

async function openedAt(pageId: string): Promise<PageWindow> {
  const window = new PageWindow(loom, pageId);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}
const textOf = async (pageId: string) => (await openedAt(pageId)).text;

const keepDailyNotes = () => loom.client.dailyNotes.keepIn({ projectId });

test("a note goes to the end of its day's, with the time in front, and an open window shows it at once", async () => {
  await keepDailyNotes();
  const answer = await loom.client.quickNote.write(note("Ask the landlord about the keys"));
  expect(answer).toMatchObject({
    outcome: "written",
    day: "2026-12-28",
    page: { title: "Monday, 28 December 2026" },
  });
  const today = (await loom.client.dailyNotes.openToday())!;
  expect((answer as { page: Page }).page.id).toBe(today.id);

  const phone = await connectClient(server);
  const open = new PageWindow(phone, today.id);
  await vi.waitFor(() => expect(open.isOpen).toBe(true));
  await written(note("Boxes:\n\n  small ones\nbig ones  "));
  await vi.waitFor(() =>
    expect(open.text).toBe(
      "14:05 Ask the landlord about the keys\n14:05 Boxes:\n  small ones\nbig ones",
    ),
  );
  const [version] = await loom.client.page.versions({ pageId: today.id });
  expect(version!.by).toEqual({ kind: "person" });
  phone.close();
});

/** Today's note, open in a window that is in its empty last line, and in another one. */
async function inAnEmptyLastLine(before: string) {
  await keepDailyNotes();
  const today = (await loom.client.dailyNotes.openToday())!;
  const open = await openedAt(today.id);
  const other = await openedAt(today.id);
  if (before !== "") {
    open.type(before);
    open.newLine();
  }
  await vi.waitFor(() => expect(other.text).toBe(open.text));
  return { open, other };
}

const meanwhile: [string, string, (window: PageWindow) => void, string][] = [
  ["types in it", "", (window) => window.type("Milk"), "14:05 Ask\n14:06 Two\nMilk"],
  ["types in it", "Rain", (window) => window.type("Milk"), "Rain\n14:05 Ask\n14:06 Two\nMilk"],
  [
    "goes on in a line after it",
    "Rain",
    (window) => {
      window.type("Milk");
      window.newLine();
      window.type("Eggs");
    },
    "Rain\n14:05 Ask\n14:06 Two\nMilk\nEggs",
  ],
  ["deletes it", "Rain", (window) => window.eraseEmptyLine(), "Rain\n14:05 Ask\n14:06 Two"],
  ["leaves it", "Rain", () => {}, "Rain\n14:05 Ask\n14:06 Two\n"],
];
test.each(meanwhile)(
  "notes stay paragraphs of their own while the person %s, the empty last line (after “%s”)",
  async (_what, before, does, text) => {
    const { open, other } = await inAnEmptyLastLine(before);
    // It hears nothing of the notes before it wrote its own words, as without a connection.
    open.line = "cut";
    does(open);
    await written(note("Ask"));
    await written(note("Two", { writtenAt: new Date(2026, 11, 28, 14, 6).getTime() }));
    open.line = "good";
    open.sync.typed();
    await vi.waitFor(() => expect(other.text).toBe(text), { timeout: 3000 });
    await vi.waitFor(() => expect(open.text).toBe(text));
  },
);

test("one that is sent again is written once, also after a restart, and never brings back what was deleted", async () => {
  await keepDailyNotes();
  const sent = note("Ask the landlord");
  // At once, as by two windows of a device that both found it.
  const answers = await Promise.all([1, 2, 3].map(() => loom.client.quickNote.write(sent)));
  expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  const [first] = answers;
  await restart(new Date(2026, 11, 30, 8));
  expect(await loom.client.quickNote.write(sent)).toEqual(first);
  const { id } = (first as { page: Page }).page;
  expect(await textOf(id)).toBe("14:05 Ask the landlord");

  await loom.client.page.remove({ pageId: id });
  expect(await loom.client.quickNote.write(sent)).toEqual({
    outcome: "written",
    page: null,
    day: "2026-12-28",
  });
  expect((await loom.client.dailyNotes.openToday())!.title).toBe("Wednesday, 30 December 2026");
});

test("one that waited goes into the note of the day it was written, which is made for it", async () => {
  await keepDailyNotes();
  await server.setClock(new Date(2026, 11, 29, 8));
  const late = await written(
    note("The meter reads 4210", { writtenAt: new Date(2026, 11, 28, 23, 59).getTime() }),
  );
  expect(late.title).toBe("Monday, 28 December 2026");
  expect(await textOf(late.id)).toBe("23:59 The meter reads 4210");
  // A phone whose clock is ahead writes in no day that has yet to come.
  const early = await written(note("Now", { writtenAt: new Date(2026, 11, 30, 1).getTime() }));
  expect(early.title).toBe("Tuesday, 29 December 2026");
  expect(await textOf(early.id)).toBe("08:00 Now");
});

test("without a Database for the daily notes nothing is written, and it says what to settle first", async () => {
  const sent = note("Ask the landlord");
  const { client } = loom;
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "project" });
  const database = await keepDailyNotes();
  await client.page.remove({ pageId: database.id });
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "daily-notes" });
  await client.trash.restore({ id: database.id });
  expect((await written(sent)).parentId).toBe(database.id);
});

/** An address in a Page's text that leads to itself. */
const link = (href: string) => ({
  type: "text",
  text: href,
  marks: [{ type: "link", attrs: { href } }],
});

test("links, pictures and any other file go along, also before they have arrived", async () => {
  await keepDailyNotes();
  const address = "https://en.wikipedia.org/wiki/Key_(lock)";
  const [photo, plan] = ["a", "b"].map((letter) => letter.repeat(64)) as [string, string];
  const { id } = await written(
    note(`See ${address}. Then (www.example.com or https://example.com/?a=1&b=2)`, {
      files: [
        { id: photo, name: "keys.jpg", size: 3, width: 4, height: 3 },
        { id: plan, name: "plan.dwg", size: 9 },
      ],
    }),
  );
  const { content } = (await openedAt(id)).state.doc.toJSON() as {
    content: { type: string; attrs?: object; content?: { text: string; marks?: object[] }[] }[];
  };
  expect(content[0]!.content).toEqual([
    { type: "text", text: "14:05 See " },
    link(address),
    { type: "text", text: ". Then (www.example.com or " },
    link("https://example.com/?a=1&b=2"),
    { type: "text", text: ")" },
  ]);
  expect(content.slice(1)).toMatchObject([
    { type: "picture", attrs: { id: photo, name: "keys.jpg", width: 4, height: 3 } },
    { type: "file", attrs: { id: plan, name: "plan.dwg", size: 9 } },
  ]);
  // A photo alone is a note too, and nothing at all is none.
  const alone = { files: [{ id: photo, name: "keys.jpg", size: 3, width: 4, height: 3 }] };
  await written(note("", alone));
  expect((await openedAt(id)).state.doc.child(3).textContent).toBe("14:05");
  await expect(loom.client.quickNote.write(note(" \n"))).rejects.toThrow("Input validation failed");
});

/** A Database of this name whose rows are Tasks. */
async function taskDatabase(title: string, project = projectId) {
  const { client } = loom;
  const place = { projectId: project, workspaceId: null, parentId: null };
  const { id } = await client.page.create({ ...place, title, database: true });
  const { property: status } = await client.database.addProperty({
    databaseId: id,
    type: "status",
  });
  return { id, status };
}

test("a Task's first line is its title and the rest its text, and it starts with the first status to do", async () => {
  const tasks = await taskDatabase("Tasks");
  // One before the others under To do.
  const { option: soon } = await loom.client.database.addOption({
    databaseId: tasks.id,
    propertyId: tasks.status.id,
    name: "Soon",
    part: "todo",
  });
  await loom.client.database.changeOption({
    databaseId: tasks.id,
    propertyId: tasks.status.id,
    optionId: soon.id,
    before: tasks.status.options![0]!.id,
  });
  const sent = note("\n Hand over the keys \nTo the landlord\n\nAt noon", {
    files: [{ id: "a".repeat(64), name: "keys.jpg", size: 3, width: 4, height: 3 }],
    task: { databaseId: tasks.id, due: null },
  });
  const answer = await loom.client.quickNote.write(sent);
  expect(answer).toMatchObject({ outcome: "written", day: null });
  const { page } = answer as { page: Page };
  expect(page).toMatchObject({ title: "Hand over the keys", parentId: tasks.id });
  const { doc } = (await openedAt(page.id)).state;
  expect(doc.children.map((block) => block.textContent || block.type.name)).toEqual([
    "To the landlord",
    "At noon",
    "picture",
  ]);
  expect((await DatabaseWindow.open(loom, tasks.id)).holds(page)).toEqual({ Status: soon.id });
  // The daily notes aren't asked for, and nothing goes there.
  expect((await loom.client.quickNote.write(sent)).outcome).toBe("written");
  expect((await loom.client.page.list().then((events) => events.next())).value).toMatchObject({
    data: { length: 2 },
  });

  const long = "word ".repeat(400).trim();
  const wordy = await written(note(long, { task: { databaseId: tasks.id, due: null } }));
  expect(wordy.title).toHaveLength(1000);
  expect(await textOf(wordy.id)).toBe(long);
});

/** Where a Task can go, as a box that opens now hears it. */
async function taskDatabases(): Promise<TaskDatabases> {
  const events = await loom.client.quickNote.taskDatabases();
  const { value } = await events.next();
  await events.return();
  return (value as { data: TaskDatabases }).data;
}

/** Where a Task can go, as a window that stays open has it: always the newest that was said. */
async function openBox() {
  const box: { shows?: TaskDatabases } = {};
  const events = await loom.client.quickNote.taskDatabases();
  void (async () => {
    for await (const { data } of events) box.shows = data;
  })().catch(() => {});
  return box;
}

test("a box that stays open hears of each Database for Tasks as it comes, changes and goes", async () => {
  const { client } = loom;
  const box = await openBox();
  const offers = (now: object) => vi.waitFor(() => expect(box.shows).toMatchObject(now));
  await offers({ databases: [], last: null });
  // In another window the first one is made; it takes Tasks once it has a Status.
  const tasks = await taskDatabase("Tasks");
  await offers({ databases: [{ id: tasks.id, projectName: "Moving" }], last: null });
  await client.page.update({ pageId: tasks.id, client: "a window", nth: 1, title: "To do" });
  await offers({ databases: [{ title: "To do" }] });

  const { id: other } = await client.project.add({ name: "Garden" });
  const jobs = await taskDatabase("Jobs", other);
  await written(note("Prune", { task: { databaseId: jobs.id, due: null } }));
  await offers({ databases: [{ id: jobs.id }, { id: tasks.id }], last: jobs.id });
  await client.page.remove({ pageId: jobs.id });
  await offers({ databases: [{ id: tasks.id }], last: null });
  await client.trash.restore({ id: jobs.id });
  await offers({ databases: [{ id: jobs.id }, { id: tasks.id }], last: jobs.id });
  await client.database.removeProperty({ databaseId: tasks.id, propertyId: tasks.status.id });
  await offers({ databases: [{ id: jobs.id }] });
});

test("the box offers every Database whose rows are Tasks, and which got the last one", async () => {
  const { client } = loom;
  const { id: other } = await client.project.add({ name: "Garden" });
  const [moving, garden] = [await taskDatabase("Tasks"), await taskDatabase("Jobs", other)];
  // Neither is one of them: no Status, and in the Trash.
  await client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title: "Books",
    database: true,
  });
  const gone = await taskDatabase("Old tasks");
  await client.page.remove({ pageId: gone.id });

  const databases = [
    { id: garden.id, title: "Jobs", projectId: other, projectName: "Garden", hasDueDate: false },
    { id: moving.id, title: "Tasks", projectId, projectName: "Moving", hasDueDate: false },
  ];
  expect(await taskDatabases()).toMatchObject({ databases, last: null });
  await written(note("Hand over the keys", { task: { databaseId: moving.id, due: null } }));
  await written(note("Prune", { task: { databaseId: garden.id, due: null } }));
  await keepDailyNotes();
  await written(note("Not a Task"));
  expect(await taskDatabases()).toMatchObject({ databases, last: garden.id });

  // Once it is gone the one before counts.
  await client.page.remove({ pageId: garden.id });
  expect(await taskDatabases()).toMatchObject({
    databases: [databases[1]],
    last: moving.id,
  });
});

test("a Task gets its day in the Date that the person marked, once there is one", async () => {
  const { client } = loom;
  const tasks = await taskDatabase("Tasks");
  const databaseId = tasks.id;
  const sent = note("Hand over the keys", { task: { databaseId, due: "2026-12-29" } });
  const { property } = await client.database.addProperty({ databaseId, type: "date" });
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "due-date" });

  await client.database.setDueDate({ databaseId, propertyId: property.id });
  expect((await taskDatabases()).databases).toEqual([
    expect.objectContaining({ id: databaseId, hasDueDate: true }),
  ]);
  const task = await written(sent);
  for await (const event of await client.database.openTasks()) {
    expect(event.data.tasks).toMatchObject([{ page: task.id, databaseId, due: "2026-12-29" }]);
    break;
  }
});

test("a Task whose Database is gone, or can't hold its day, isn't written and nothing of it is lost quietly", async () => {
  const { client } = loom;
  const tasks = await taskDatabase("Tasks");
  const sent = note("Hand over the keys", { task: { databaseId: tasks.id, due: "2026-12-29" } });
  // However many Dates it has: none of them is marked as the one that says when a Task is due.
  await client.database.addProperty({ databaseId: tasks.id, type: "date" });
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "due-date" });
  await client.page.remove({ pageId: tasks.id });
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "database" });
  await client.trash.restore({ id: tasks.id });
  await client.database.removeProperty({ databaseId: tasks.id, propertyId: tasks.status.id });
  const undated = { ...sent, task: { databaseId: tasks.id, due: null } };
  expect(await client.quickNote.write(undated)).toEqual({ outcome: "asks", asks: "database" });
});

const value = (of: Property, words: string, option?: string): QuickValue => ({
  property: of.id,
  name: of.name,
  words,
  ...(option ? { option } : {}),
});

/** A Database of plants with one Property of each kind that Quick note can ask for. */
async function plants() {
  const { client } = loom;
  const { id: databaseId } = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: null,
    title: "Plants",
    database: true,
  });
  const window = await DatabaseWindow.open(loom, databaseId);
  const view = window.setup!.views[0]!.id;
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type, view })).property;
  const properties = {
    site: await add("Site", "web"),
    height: await add("Height", "number"),
    sown: await add("Sown", "date"),
    bed: await add("Bed", "choice"),
    seen: await add("Seen", "checkbox"),
    note: await add("Note", "text"),
    stage: await add("Stage", "status"),
  };
  const [north, south] = await Promise.all(
    ["North", "South"].map(async (name) => {
      const its = { databaseId, propertyId: properties.bed.id };
      return (await client.database.addOption({ ...its, name })).option;
    }),
  );
  return { databaseId, ...properties, north: north!, south: south!, window };
}

test("a row holds what was typed, the rest is its text, and it starts from the Template", async () => {
  const { client } = loom;
  const { databaseId, height, sown, bed, seen, note: said, south, stage, ...of } = await plants();
  const template = await client.page.create({
    projectId,
    workspaceId: null,
    parentId: databaseId,
    title: "",
    template: true,
    values: { [height.id]: 5, [said.id]: "From seed" },
  });
  await client.database.setEveryTemplate({ databaseId, template: template.id });
  const values = [
    value(height, "12,50"),
    value(sown, "2026-12-27"),
    value(bed, "Southern", south.id),
    value(seen, "Yes"),
  ];
  const sent = note("Fern\nBehind the shed", { row: { databaseId, values } });
  const page = await written(sent);
  expect(page).toMatchObject({ title: "Fern", parentId: databaseId });
  expect(await textOf(page.id)).toBe("Behind the shed");
  await vi.waitFor(() =>
    expect(of.window.holds(page)).toEqual({
      Height: 12.5,
      Sown: "2026-12-27",
      Bed: south.id,
      Seen: true,
      Note: "From seed",
      Stage: stage.options![0]!.id,
    }),
  );
  expect((await written(sent)).id).toBe(page.id);
});

test("what doesn't fit a row's Database any more is said, and nothing is written", async () => {
  const { client } = loom;
  const { databaseId, height, bed, sown, south, north, ...of } = await plants();
  const [tall, dug, there] = [
    value(height, "tall"),
    value(sown, "2026-12-27"),
    value(bed, "South", south.id),
  ];
  const sent = note("Fern", { row: { databaseId, values: [tall, dug, there] } });
  await client.database.removeProperty({ databaseId, propertyId: sown.id });
  await client.database.removeOption({ databaseId, propertyId: bed.id, optionId: south.id });
  expect(await client.quickNote.write(sent)).toEqual({
    outcome: "asks",
    asks: "values",
    misfits: [
      { ...tall, why: "This isn't a number." },
      { ...dug, why: "It isn't in this Database any more." },
      { ...there, why: "There is no such value." },
    ],
  });
  // One that was renamed is still meant, and one that is gone goes by its name.
  await client.database.changeOption({
    databaseId,
    propertyId: bed.id,
    optionId: north.id,
    name: "South",
  });
  const page = await written(note("Fern", { row: { databaseId, values: [there] } }));
  await vi.waitFor(() => expect(of.window.holds(page)["Bed"]).toBe(north.id));
  await client.page.remove({ pageId: databaseId });
  expect(await client.quickNote.write(sent)).toEqual({ outcome: "asks", asks: "database" });
  const both = { ...sent, task: { databaseId, due: null } };
  await expect(client.quickNote.write(both)).rejects.toThrow("Input validation failed");
});

test("the box hears which Databases take rows, and what each asks for", async () => {
  const { client } = loom;
  const box = await openBox();
  const { databaseId, height, sown, bed, seen, note: said } = await plants();
  const asks = (...of: Property[]) =>
    vi.waitFor(() =>
      expect(box.shows!.rows.databases).toMatchObject([
        {
          id: databaseId,
          title: "Plants",
          projectName: "Moving",
          asks: of.map(({ id }) => ({ id })),
        },
      ]),
    );
  await asks(height, sown, bed);
  await client.database.setQuickEntry({ databaseId, properties: [seen.id, height.id, said.id] });
  await asks(seen, height, said);
  await client.database.removeProperty({ databaseId, propertyId: height.id });
  await asks(seen, said);
  await client.database.setQuickEntry({ databaseId, properties: [] });
  await asks();

  // The daily notes' Database takes none, and a row is no Task.
  await keepDailyNotes();
  await written(note("Fern", { row: { databaseId, values: [] } }));
  await vi.waitFor(() => expect(box.shows!.rows.last).toBe(databaseId));
  await asks();
  expect(box.shows!.last).toBeNull();
});
