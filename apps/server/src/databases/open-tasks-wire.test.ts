// The due date of a Database, and the list of what is still to do in all of them, over
// the wire: marked and filled in by one window, seen by another.

import type { ListedTask, OpenTasks, Page, StatusPart } from "@loom/contract";
import { optionsOf, withTasksChanged } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { DatabaseWindow } from "../testing/database-window.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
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

const newPage = (title: string, more: Partial<Parameters<typeof make>[0]> = {}) =>
  make({ projectId, workspaceId: null, parentId: null, title, ...more });
const make = (page: Parameters<typeof loom.client.page.create>[0]) => loom.client.page.create(page);

/** A Database with a Status and two Dates, a window on it, and what one can do there. */
async function work(more: Parameters<typeof newPage>[1] = {}) {
  const { client } = loom;
  const database = await newPage("Work", { database: true, ...more });
  const databaseId = database.id;
  const add = async (name: string, type: "status" | "date" | "text") =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const status = await add("Status", "status");
  const [due, bought] = [await add("Due", "date"), await add("Bought", "date")];
  const window = await DatabaseWindow.open(loom, databaseId);
  const statusIn = (part: StatusPart) => optionsOf(status).find((each) => each.part === part)!.id;
  return {
    database,
    window,
    ids: { status: status.id, due: due.id, bought: bought.id },
    statusIn,
    add,
    mark: (propertyId: string | null) => client.database.setDueDate({ databaseId, propertyId }),
    row: (title: string, values: Record<string, string> = {}) =>
      client.page.create({
        projectId: database.projectId,
        workspaceId: database.workspaceId,
        parentId: databaseId,
        title,
        values,
      }),
    fill: (row: Page, values: Record<string, string | null>) =>
      client.database.setValues({ rows: [{ page: row.id, values }] }),
  };
}

/** A window with the list open. */
class TaskWindow {
  list: OpenTasks = { statuses: [], tasks: [] };
  deltas = 0;
  /** Those that came or changed since, and those that went. */
  readonly told: ListedTask[] = [];
  readonly gone: string[] = [];

  static async open({ client }: WsClient): Promise<TaskWindow> {
    const window = new TaskWindow();
    const events = await client.database.openTasks();
    const first = await events.next();
    if (first.done || first.value.type !== "snapshot") throw new Error("It didn't open");
    window.list = first.value.data;
    void (async () => {
      for await (const { type, data } of events) {
        if (type === "snapshot") continue;
        window.deltas += 1;
        window.told.push(...data.tasks);
        window.gone.push(...data.gone);
        window.list = withTasksChanged(window.list, data);
      }
    })().catch(() => {});
    return window;
  }

  of = (page: { id: string }) => this.list.tasks.find((task) => task.page === page.id);
}

test("one Date is the due date, and another one in its place", async () => {
  const { mark, window, ids, database } = await work();
  const { changes } = await mark(ids.due);
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(ids.due));
  expect(changes).toHaveLength(1);
  // Marked already: nothing changes, and the history says nothing.
  expect((await mark(ids.due)).changes).toEqual([]);

  await mark(ids.bought);
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(ids.bought));
  await mark(null);
  await vi.waitFor(() => expect(window.setup!.dueDate).toBeUndefined());
  // It is as much of a Database as before.
  expect(window.names).toEqual(["Status", "Due", "Bought"]);
  expect((await newPage("Row", { parentId: database.id })).parentId).toBe(database.id);
});

test("only a Date that is there can be the due date", async () => {
  const { mark, ids, add } = await work();
  const notes = await add("Notes", "text");
  await expect(mark(notes.id)).rejects.toThrow(
    "Only a Date, or a Formula that gives one, can be the due date.",
  );
  await expect(mark(ids.status)).rejects.toThrow(
    "Only a Date, or a Formula that gives one, can be the due date.",
  );
  const elsewhere = await work();
  await expect(mark(elsewhere.ids.due)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("Undo and Redo of the mark, but not over a later one", async () => {
  const { mark, window, ids } = await work();
  const { client } = loom;
  await mark(ids.due);
  const other = await mark(ids.bought);
  const back = await client.database.takeBack({ changes: other.changes });
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(ids.due));
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(ids.bought));

  const first = await mark(ids.due);
  await mark(null);
  expect((await client.database.takeBack({ changes: first.changes })).left).toMatchObject([
    { left: [{ what: "due-date" }] },
  ]);
  expect(window.setup!.properties).toHaveLength(3);
});

test("a due date that was taken back is none, and is one again after the Redo", async () => {
  const { mark, window, database } = await work();
  const { client } = loom;
  const { property, changes } = await client.database.addProperty({
    databaseId: database.id,
    name: "Until",
    type: "date",
  });
  await mark(property.id);
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(property.id));
  const back = await client.database.takeBack({ changes });
  await vi.waitFor(() => expect(window.setup!.dueDate).toBeUndefined());
  await client.database.takeBack({ changes: back.changes });
  await vi.waitFor(() => expect(window.setup!.dueDate).toBe(property.id));
});

test("the list has what is open in every Database, and when it is due", async () => {
  const boats = await work();
  const garden = await work();
  await boats.mark(boats.ids.due);
  const mast = await boats.row("Mast", { [boats.ids.due]: "2027-01-05" });
  const hull = await boats.row("Hull", { [boats.ids.bought]: "2026-01-05" });
  const done = await boats.row("Sails", { [boats.ids.status]: boats.statusIn("done") });
  // Without a due date: what is in its Dates says nothing.
  const bed = await garden.row("Bed", { [garden.ids.due]: "2027-01-05" });
  const plain = await newPage("Not a Task");

  const { list, of } = await TaskWindow.open(loom);
  expect(of(mast)).toEqual({
    page: mast.id,
    databaseId: boats.database.id,
    status: boats.statusIn("todo"),
    due: "2027-01-05",
  });
  expect(of(hull)?.due).toBeNull();
  const call = await boats.row("Call the yard", { [boats.ids.due]: "2027-01-05T14:30" });
  await vi.waitFor(async () =>
    expect((await TaskWindow.open(loom)).of(call)?.due).toBe("2027-01-05T14:30"),
  );
  expect(of(bed)).toMatchObject({ databaseId: garden.database.id, due: null });
  expect(of(done)).toBeUndefined();
  expect(of(plain)).toBeUndefined();
  const status = list.statuses.find(({ databaseId }) => databaseId === boats.database.id)?.status;
  expect(status).toMatchObject({ id: boats.ids.status, type: "status" });
});

test("it follows what is filled in, marked and done elsewhere", async () => {
  const { mark, row, fill, ids, statusIn } = await work();
  const mast = await row("Mast", { [ids.due]: "2027-01-05" });
  const hull = await row("Hull");
  const window = await TaskWindow.open(loom);
  expect(window.of(mast)?.due).toBeNull();

  await mark(ids.due);
  await vi.waitFor(() => expect(window.of(mast)?.due).toBe("2027-01-05"));
  expect(window.deltas).toBe(1);
  await fill(mast, { [ids.due]: "2027-02-01", [ids.status]: statusIn("doing") });
  await vi.waitFor(() =>
    expect(window.of(mast)).toMatchObject({ due: "2027-02-01", status: statusIn("doing") }),
  );
  // Another Property is no news.
  await fill(mast, { [ids.bought]: "2020-01-01" });

  // Done is told of, so that it can stay on the screen; who opens the list now sees none.
  await fill(mast, { [ids.status]: statusIn("done") });
  await vi.waitFor(() => expect(window.of(mast)?.status).toBe(statusIn("done")));
  expect(window.deltas).toBe(3);
  expect(window.gone).toEqual([]);
  const later = await TaskWindow.open(loom);
  expect(later.of(mast)).toBeUndefined();
  expect(later.of(hull)).toBeDefined();

  const anchor = await row("Anchor");
  await vi.waitFor(() => expect(later.of(anchor)).toBeDefined());
  await fill(mast, { [ids.status]: statusIn("todo") });
  await vi.waitFor(() => expect(later.of(mast)?.due).toBe("2027-02-01"));
});

test("a due date that a Formula gives follows whatever it is worked out from", async () => {
  const { client } = loom;
  const { database, ids, row, fill, mark, window } = await work();
  const trips = await newPage("Trips", { database: true });
  const start = (
    await client.database.addProperty({ databaseId: trips.id, name: "Start", type: "date" })
  ).property;
  const trip = await newPage("Kiel", {
    parentId: trips.id,
    values: { [start.id]: "2027-02-10" },
  });
  const databaseId = database.id;
  const { property: link } = await client.database.addProperty({
    databaseId,
    name: "Trip",
    type: "pages",
  });
  await client.database.changeProperty({
    databaseId,
    propertyId: link.id,
    linksTo: trips.id,
    single: true,
  });
  const formula = `IF({property:${link.id}}="",{property:${ids.bought}}+14,{property:${link.id}}.{property:${start.id}}-1)`;
  const { property: ready } = await client.database.addProperty({
    databaseId,
    name: "Ready by",
    type: "formula",
    formula,
  });
  const sail = await row("Mend the sail", { [ids.bought]: "2027-01-01" });
  const rope = await row("Buy rope");
  await client.database.setValues({ rows: [{ page: rope.id, values: { [link.id]: [trip.id] } }] });
  await mark(ready.id);
  const tasks = await TaskWindow.open(loom);
  const due = () => [tasks.of(sail)?.due, tasks.of(rope)?.due];
  expect(due()).toEqual(["2027-01-15", "2027-02-09"]);
  await fill(sail, { [ids.bought]: "2027-01-05" });
  await vi.waitFor(() => expect(due()).toEqual(["2027-01-19", "2027-02-09"]));
  await client.database.setValues({ rows: [{ page: trip.id, values: { [start.id]: null } }] });
  await vi.waitFor(() => expect(due()[1]).not.toBe("2027-02-09"));
  // One that gives something else by now is none, and stays marked.
  await client.database.changeProperty({ databaseId, propertyId: ready.id, formula: "1+1" });
  await vi.waitFor(() => expect(due()).toEqual([null, null]));
  expect(window.setup!.dueDate).toBe(ready.id);
});

test("a new status is known with the first Task that has it", async () => {
  const { row, ids, database, fill } = await work();
  const { client } = loom;
  const mast = await row("Mast");
  const window = await TaskWindow.open(loom);
  const { option } = await client.database.addOption({
    databaseId: database.id,
    propertyId: ids.status,
    name: "Waiting",
    part: "doing",
  });
  const statuses = () =>
    optionsOf(
      window.list.statuses.find(({ databaseId }) => databaseId === database.id)!.status,
    ).map(({ name }) => name);
  await vi.waitFor(() => expect(statuses()).toContain("Waiting"));
  await fill(mast, { [ids.status]: option.id });
  await vi.waitFor(() => expect(window.of(mast)?.status).toBe(option.id));
});

test("a Task in the Trash is none, whether it, its Database or its Project went there", async () => {
  const { client } = loom;
  const { id } = await client.project.add({ name: "Garden" });
  const { row, database } = await work({ projectId: id });
  const bed = await row("Bed");
  const window = await TaskWindow.open(loom);
  const goesAndComes = async (goes: () => Promise<unknown>, trashId: string) => {
    await goes();
    await vi.waitFor(() => expect(window.of(bed)).toBeUndefined());
    await client.trash.restore({ id: trashId });
    await vi.waitFor(() => expect(window.of(bed)).toBeDefined());
  };
  await goesAndComes(() => client.page.remove({ pageId: bed.id }), bed.id);
  await goesAndComes(() => client.page.remove({ pageId: database.id }), database.id);
  await goesAndComes(() => client.project.remove({ id }), id);
});

test("without its Status a row is no Task, and without its Date it has no day, until they are back", async () => {
  const { client } = loom;
  const { row, mark, ids, database, statusIn } = await work();
  const databaseId = database.id;
  await mark(ids.due);
  const mast = await row("Mast", { [ids.due]: "2027-01-05" });
  const window = await TaskWindow.open(loom);
  const isDue = (due: string | null) =>
    vi.waitFor(() => expect(window.of(mast)).toMatchObject({ due, status: statusIn("todo") }));
  await isDue("2027-01-05");

  await client.database.removeProperty({ databaseId, propertyId: ids.due });
  await isDue(null);
  await client.trash.restore({ id: ids.due });
  await isDue("2027-01-05");
  const { changes } = await client.database.changeType({
    databaseId,
    propertyId: ids.due,
    type: "text",
  });
  await isDue(null);
  await client.database.takeBack({ changes });
  await isDue("2027-01-05");

  await client.database.removeProperty({ databaseId, propertyId: ids.status });
  await vi.waitFor(() => expect(window.of(mast)).toBeUndefined());
  const hasStatus = () => window.list.statuses.some((each) => each.databaseId === databaseId);
  expect(hasStatus()).toBe(false);
  await client.trash.restore({ id: ids.status });
  await isDue("2027-01-05");
  expect(hasStatus()).toBe(true);
});

test("a Template is no Task, nor is a row of a Database that is in one", async () => {
  const { client } = loom;
  const { row, ids, statusIn, database, fill } = await work();
  const window = await TaskWindow.open(loom);
  const mast = await row("Mast");
  const template = await client.page.saveAsTemplate({ pageId: mast.id });
  await fill(template, { [ids.status]: statusIn("doing") });
  const inside = await work({ parentId: template.id });
  const deep = await inside.row("Sand it");
  const last = await row("Hull");
  await vi.waitFor(() => expect(window.of(last)).toBeDefined());
  expect([window.of(template), window.of(deep)]).toEqual([undefined, undefined]);
  expect(window.list.tasks.filter((task) => task.databaseId === database.id)).toHaveLength(2);

  // Out of the Template its rows are Tasks, and back in it they aren't.
  const move = (parentId: string | null) =>
    client.page.move({
      pageId: inside.database.id,
      to: { in: { projectId: database.projectId, workspaceId: null, parentId } },
    });
  await move(null);
  await vi.waitFor(() => expect(window.of(deep)).toBeDefined());
  await move(template.id);
  await vi.waitFor(() => expect(window.of(deep)).toBeUndefined());
});

test("a copy has its own due date, and none for one in the Trash", async () => {
  const { client } = loom;
  const { ids, mark, database } = await work();
  await mark(ids.due);
  const template = await client.page.saveAsTemplate({ pageId: database.id });
  const { setup } = await DatabaseWindow.open(loom, template.id);
  const own = setup!.properties.find(({ name }) => name === "Due")!.id;
  expect(own).not.toBe(ids.due);
  expect(setup!.dueDate).toBe(own);
  await client.database.removeProperty({ databaseId: template.id, propertyId: own });
  const copy = await newPage("Copy", { from: template.id });
  expect((await DatabaseWindow.open(loom, copy.id)).setup).not.toHaveProperty("dueDate");
});

test("a row that is moved out of its Database is no Task any more", async () => {
  const { row } = await work();
  const mast = await row("Mast");
  const window = await TaskWindow.open(loom);
  await loom.client.page.move({
    pageId: mast.id,
    to: { in: { projectId, workspaceId: null, parentId: null } },
  });
  await vi.waitFor(() => expect(window.gone).toEqual([mast.id]));
});

test("the Tasks of a Workspace go when it closes", async () => {
  const { client } = loom;
  const repository = await makeRepo();
  const { id } = await client.project.add({ path: repository });
  const workspace = await client.workspace.create({ projectId: id, name: "Rigging" });
  const { row } = await work({ projectId: id, workspaceId: workspace.id });
  const rope = await row("Rope");
  const window = await TaskWindow.open(loom);
  expect(window.of(rope)).toBeDefined();
  // It is still being made.
  await vi.waitFor(() => client.workspace.close({ workspaceId: workspace.id }), 5000);
  await vi.waitFor(() => expect(window.of(rope)).toBeUndefined());
});
