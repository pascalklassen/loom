// Daily notes over the wire: the first time a Project is picked, "Today" opens or makes
// today's, and a day has at most one, by whatever way a second one would come.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  applyListDelta,
  rowsIn,
  type DailyNotes,
  type ListDelta,
  type Page,
  type PagePlace,
} from "@loom/contract";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let phone: WsClient;
let projectId: string;
beforeEach(async () => {
  // A Monday.
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 11, 28, 9) });
  loom = await connectClient(server);
  phone = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Home" })).id;
});
afterEach(async () => {
  loom?.close();
  phone?.close();
  await server?.stop();
});

const monday = "2026-12-28";
const tuesday = "2026-12-29";

/** What a window shows of them, as it follows them. */
async function following({ client }: WsClient) {
  const window: { now: DailyNotes | null; pages: Page[] } = { now: null, pages: [] };
  const notes = await client.dailyNotes.get();
  const pages = await client.page.list();
  void (async () => {
    for await (const { data } of notes) window.now = data;
  })().catch(() => {});
  void (async () => {
    for await (const event of pages) {
      window.pages =
        event.type === "snapshot"
          ? event.data
          : applyListDelta(window.pages, event.data as ListDelta<Page>);
    }
  })().catch(() => {});
  await vi.waitFor(() => expect(window.now).not.toBeNull());
  return window;
}

/** Daily notes in Home, their Database open in a window, and the ways to its days. */
async function kept() {
  const database = await loom.client.dailyNotes.keepIn({ projectId });
  const window = await DatabaseWindow.open(loom, database.id);
  const day = window.setup!.properties[0]!.id;
  const today = async () => (await loom.client.dailyNotes.openToday())!;
  return {
    database,
    window,
    day,
    today,
    setDay: (row: Pick<Page, "id">, value: string | null) =>
      loom.client.database.setValues({ rows: [{ page: row.id, values: { [day]: value } }] }),
    dayOf: async (row: Pick<Page, "id">) => {
      const fresh = await DatabaseWindow.open(loom, database.id);
      return fresh.holds(row)["Day"];
    },
    row: () =>
      loom.client.page.create({
        projectId: database.projectId,
        workspaceId: null,
        parentId: database.id,
        title: "Another",
      }),
  };
}

test("the first time a Project is picked, and Today makes one note that day and opens it from then on", async () => {
  const window = await following(phone);
  expect(window.now).toEqual({ databaseId: null, todaysId: null });
  expect(await loom.client.dailyNotes.openToday()).toBeNull();

  const database = await loom.client.dailyNotes.keepIn({ projectId });
  expect(database).toMatchObject({ projectId, parentId: null, title: "Daily notes" });
  const { setup } = await DatabaseWindow.open(loom, database.id);
  const [day] = setup!.properties;
  expect(day).toMatchObject({ name: "Day", type: "date" });
  // A table with the newest first.
  expect(setup!.views).toMatchObject([
    { layout: "table", shown: [day!.id], sorts: [{ property: day!.id, down: true }] },
  ]);
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: database.id, todaysId: null }));

  const note = await loom.client.dailyNotes.openToday();
  expect(note).toMatchObject({ parentId: database.id, title: "Monday, 28 December 2026" });
  expect((await DatabaseWindow.open(loom, database.id)).holds(note!)).toEqual({ Day: monday });
  await vi.waitFor(() =>
    expect(window.now).toEqual({ databaseId: database.id, todaysId: note!.id }),
  );
  expect((await phone.client.dailyNotes.openToday())!.id).toBe(note!.id);
});

test("two devices that ask at once get the same Database and the same note", async () => {
  const { id: other } = await loom.client.project.add({ name: "Work" });
  const databases = await Promise.all([
    loom.client.dailyNotes.keepIn({ projectId }),
    phone.client.dailyNotes.keepIn({ projectId: other }),
  ]);
  expect(databases[1]).toEqual(databases[0]);
  const notes = await Promise.all(
    [loom, phone, loom, phone].map(({ client }) => client.dailyNotes.openToday()),
  );
  expect(new Set(notes.map((note) => note!.id)).size).toBe(1);
  const window = await following(phone);
  await vi.waitFor(() => expect(rowsIn(window.pages, databases[0])).toHaveLength(1));
});

test("today is the day where Loom runs: at midnight every window hears of a new one, and a skipped day has none", async () => {
  const { today, dayOf, database } = await kept();
  const window = await following(phone);
  const first = await today();
  await vi.waitFor(() => expect(window.now!.todaysId).toBe(first.id));
  await server.setClock(new Date(2026, 11, 28, 23, 59, 30));
  expect((await today()).id).toBe(first.id);
  await server.setClock(new Date(2026, 11, 29, 0, 0, 1));
  await vi.waitFor(() => expect(window.now!.todaysId).toBeNull());
  // Nothing is made before it is asked for.
  await server.setClock(new Date(2026, 11, 31, 8));
  const next = await today();
  expect(next.title).toBe("Thursday, 31 December 2026");
  expect(await dayOf(next)).toBe("2026-12-31");
  await vi.waitFor(() => expect(window.now!.todaysId).toBe(next.id));
  expect(
    rowsIn(window.pages, database)
      .map(({ id }) => id)
      .toSorted(),
  ).toEqual([first.id, next.id].toSorted());
});

test("a day that has a note is refused to another row, by hand and by Undo", async () => {
  const { today, setDay, dayOf, row } = await kept();
  const note = await today();
  const other = await row();
  await expect(setDay(other, monday)).rejects.toThrow(
    "28 Dec 2026 has a note already, and a day has only one.",
  );
  // Its own day again is no trouble.
  await setDay(note, monday);
  const { changes } = await setDay(note, tuesday);
  expect(await dayOf(note)).toBe(tuesday);

  // Its day is free now, for a new one.
  const second = await today();
  expect(second.id).not.toBe(note.id);
  const { left } = await loom.client.database.takeBack({ changes });
  expect(left).toEqual([{ page: note.id, left: [{ what: "value", property: "Day" }] }]);
  expect(await dayOf(note)).toBe(tuesday);
  expect(await dayOf(second)).toBe(monday);

  // Once that is given up, Undo works.
  await setDay(second, null);
  expect((await loom.client.database.takeBack({ changes })).left).toEqual([]);
  expect(await dayOf(note)).toBe(monday);
  expect((await today()).id).toBe(note.id);
});

test("one that comes back from the Trash leaves its day to the note that was made meanwhile", async () => {
  const { today, dayOf, database } = await kept();
  const window = await following(phone);
  const old = await today();
  const { client } = loom;
  await client.page.remove({ pageId: old.id });
  await vi.waitFor(() => expect(window.now!.todaysId).toBeNull());
  // Without another one it has its day again.
  await client.trash.restore({ id: old.id });
  expect(await dayOf(old)).toBe(monday);
  await vi.waitFor(() => expect(window.now!.todaysId).toBe(old.id));

  await client.page.remove({ pageId: old.id });
  const made = await today();
  expect(made.id).not.toBe(old.id);
  const { page } = await client.trash.restore({ id: old.id });
  expect(page).toMatchObject({ parentId: database.id, title: old.title });
  expect(await dayOf(old)).toBeUndefined();
  expect(await dayOf(made)).toBe(monday);
  expect((await today()).id).toBe(made.id);
});

test("one that is moved back in, or from another Database, leaves a day that has a note", async () => {
  const { today, dayOf, database, day } = await kept();
  const { client } = loom;
  const place = { projectId, workspaceId: null, parentId: null };
  const old = await today();
  const moved = await client.page.move({ pageId: old.id, to: { in: place } });
  const made = await today();
  expect(made.id).not.toBe(old.id);
  const into = { in: { ...place, parentId: database.id } };
  await client.page.move({ pageId: old.id, to: into });
  expect(await dayOf(old)).toBeUndefined();
  // An Undo of moving it out is no way around it.
  await client.database.takeBack({ changes: moved.changes });
  expect(await dayOf(old)).toBeUndefined();

  const diary = await client.page.create({ ...place, title: "Diary", database: true });
  const { property } = await client.database.addProperty({
    databaseId: diary.id,
    name: "day",
    type: "date",
  });
  const entry = async (value: string) => {
    const page = await client.page.create({ ...place, parentId: diary.id, title: value });
    await client.database.setValues({
      rows: [{ page: page.id, values: { [property.id]: value } }],
    });
    return page;
  };
  const [same, free] = [await entry(monday), await entry(tuesday)];
  expect((await client.page.move({ pageId: same.id, to: into })).left).toEqual(["day"]);
  expect((await client.page.move({ pageId: free.id, to: into })).left).toEqual([]);
  expect(await dayOf(same)).toBeUndefined();
  expect(await dayOf(free)).toBe(tuesday);
  expect(await dayOf(made)).toBe(monday);
  expect(day).not.toBe(property.id);
});

test("an old Version of a note comes back without a day that another one has by now", async () => {
  const { today, setDay, dayOf } = await kept();
  const { client } = loom;
  const note = await today();
  const [made] = await client.page.versions({ pageId: note.id });
  await server.setClock(new Date(2026, 11, 28, 12));
  await setDay(note, tuesday);
  await client.page.update({ pageId: note.id, title: "Moved on", client: "here" });
  const second = await today();
  const { left } = await client.page.restore({ pageId: note.id, versionId: made!.id });
  expect(left).toEqual([{ what: "value", property: "Day" }]);
  expect((await following(phone)).pages.find(({ id }) => id === note.id)?.title).toBe(note.title);
  expect(await dayOf(note)).toBe(tuesday);
  expect(await dayOf(second)).toBe(monday);
});

test("Claude can't give a day a second note, nor bring one back by Redo", async () => {
  const { today, dayOf, database } = await kept();
  const { client } = loom;
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const page = (title: string, value: string) => ({
    title,
    in: database.id,
    values: { Day: value },
  });
  const { turn, made } = await turnOf(chat, ["create", { pages: [page("By Claude", monday)] }]);
  const byClaude = { id: made[0]!.id };
  // It is that day's note then, also for the person.
  expect((await today()).id).toBe(byClaude.id);
  expect(await refused(chat, "create", { pages: [page("Again", monday)] })).toContain(
    "28 Dec 2026 has a note already",
  );
  const undo = (again: boolean) => client.session.undoTurn({ sessionId: chat.id, turn, again });
  await undo(false);
  const mine = await today();
  expect(mine.id).not.toBe(byClaude.id);
  await undo(true);
  expect(await dayOf(byClaude)).toBeUndefined();
  expect(await dayOf(mine)).toBe(monday);
  await did(chat, "create", { pages: [page("Tomorrow", tuesday)] });
});

test("their day stays a Date of the Database for as long as that keeps them", async () => {
  const { database, day, today, dayOf } = await kept();
  const { client } = loom;
  const note = await today();
  const its = { databaseId: database.id, propertyId: day };
  const why = "This Date says which day each daily note is for, so it stays as it is.";
  await expect(client.database.removeProperty(its)).rejects.toThrow(why);
  await expect(client.database.changeType({ ...its, type: "text" })).rejects.toThrow(why);
  await expect(client.database.changeType({ ...its, type: "number" })).rejects.toThrow(why);
  await client.database.changeProperty({ ...its, name: "For" });
  expect((await today()).id).toBe(note.id);

  await client.page.remove({ pageId: database.id });
  await client.dailyNotes.keepIn({ projectId });
  await client.trash.restore({ id: database.id });
  expect((await DatabaseWindow.open(loom, database.id)).holds(note)).toEqual({ For: monday });
  await client.database.removeProperty(its);
  expect(await dayOf(note)).toBeUndefined();
});

test("their Database takes them along to another Project, and out of the Trash", async () => {
  const { database, today } = await kept();
  const { client } = loom;
  const window = await following(phone);
  const note = await today();
  const { id: other } = await client.project.add({ name: "Work" });
  const place = { projectId: other, workspaceId: null, parentId: null };
  await client.page.move({ pageId: database.id, to: { in: place } });
  expect(await today()).toMatchObject({ id: note.id, projectId: other });

  // It says which Database it is, so that a window can offer it back.
  await client.page.remove({ pageId: database.id });
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: database.id, todaysId: null }));
  expect(await client.dailyNotes.openToday()).toBeNull();
  await client.trash.restore({ id: database.id });
  expect((await today()).id).toBe(note.id);

  await client.project.remove({ id: other });
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: database.id, todaysId: null }));
  expect(await client.dailyNotes.openToday()).toBeNull();
  await client.trash.restore({ id: other });
  await vi.waitFor(() =>
    expect(window.now).toEqual({ databaseId: database.id, todaysId: note.id }),
  );

  // Another Project may be picked meanwhile, and that one counts from then on.
  await client.page.remove({ pageId: database.id });
  const second = await client.dailyNotes.keepIn({ projectId });
  expect(second.id).not.toBe(database.id);
  await client.trash.restore({ id: database.id });
  const again = await today();
  expect(again).toMatchObject({ parentId: second.id });

  // Deleted for good, it is asked for as the first time.
  await client.page.remove({ pageId: second.id });
  await client.trash.deleteForGood({ ids: [second.id] });
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: null, todaysId: null }));
});

test("moved into a Template or a Workspace it keeps them no longer, until it is moved back", async () => {
  const { database, today, day } = await kept();
  const { client } = loom;
  const window = await following(phone);
  const note = await today();
  const directly = { projectId, workspaceId: null, parentId: null };
  const template = await client.page.create({ ...directly, title: "Move house", template: true });
  const repo = await makeRepo("house");
  // Once the server is gone: until then its git may be at work in there.
  onTestFinished(() => rmSync(dirname(repo), { recursive: true, force: true }));
  await client.project.addRepository({ id: projectId, path: repo });
  const workspace = await client.workspace.create({ projectId, name: "Paint the hall" });
  const moveTo = (place: PagePlace) => client.page.move({ pageId: database.id, to: { in: place } });

  for (const place of [
    { ...directly, parentId: template.id },
    { ...directly, workspaceId: workspace.id },
  ]) {
    await moveTo(place);
    // As before the first time: no note is made in there, and a Project is asked for.
    await vi.waitFor(() => expect(window.now).toEqual({ databaseId: null, todaysId: null }));
    expect(await client.dailyNotes.openToday()).toBeNull();
    // Its day stays one meanwhile, for when it comes back.
    const property = { databaseId: database.id, propertyId: day };
    await expect(client.database.removeProperty(property)).rejects.toThrow("stays as it is");
    await moveTo(directly);
    await vi.waitFor(() =>
      expect(window.now).toEqual({ databaseId: database.id, todaysId: note.id }),
    );
    expect((await today()).id).toBe(note.id);
  }

  // Another one takes over while it is away, and stays the one that keeps them.
  await moveTo({ ...directly, workspaceId: workspace.id });
  const second = await client.page.create({ ...directly, database: "daily-notes" });
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: second.id, todaysId: null }));
  await moveTo(directly);
  expect(await today()).toMatchObject({ parentId: second.id });
  expect(rowsIn(window.pages, database)).toMatchObject([{ id: note.id }]);

  // So does one for a Project that is picked.
  await moveTo({ ...directly, parentId: template.id });
  await client.page.move({
    pageId: second.id,
    to: { in: { ...directly, parentId: template.id } },
  });
  const third = await client.dailyNotes.keepIn({ projectId });
  expect([database.id, second.id]).not.toContain(third.id);
  expect(await today()).toMatchObject({ parentId: third.id });
});

test("the first Database from Loom's own Template keeps them, and any other is an ordinary one", async () => {
  const { client } = loom;
  const make = (more: Partial<Parameters<typeof client.page.create>[0]> = {}): Promise<Page> =>
    client.page.create({
      projectId,
      workspaceId: null,
      parentId: null,
      database: "daily-notes",
      ...more,
    });
  const window = await following(phone);
  // A Template is no place for them, nor is what is in one.
  await make({ template: true });
  const template = await make({ database: undefined, title: "Move house", template: true });
  await make({ parentId: template.id });
  expect(await client.dailyNotes.openToday()).toBeNull();

  const database = await make({ title: "Diary" });
  await vi.waitFor(() => expect(window.now).toEqual({ databaseId: database.id, todaysId: null }));
  const note = (await client.dailyNotes.openToday())!;
  expect(note).toMatchObject({ parentId: database.id, title: "Monday, 28 December 2026" });
  expect((await DatabaseWindow.open(loom, database.id)).holds(note)).toEqual({ Day: monday });
  expect((await client.dailyNotes.keepIn({ projectId })).id).toBe(database.id);

  const second = await make();
  expect((await client.dailyNotes.openToday())!.id).toBe(note.id);
  // One in the Trash gives way to the next that is made.
  await client.page.remove({ pageId: database.id });
  await client.dailyNotes.openToday();
  const third = await make();
  expect(await client.dailyNotes.openToday()).toMatchObject({ parentId: third.id });
  expect(rowsIn(window.pages, second)).toEqual([]);
});

test("one that Claude made from it keeps them too, until its turn is undone", async () => {
  const { client } = loom;
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { turn, made } = await turnOf(chat, [
    "create",
    { pages: [{ title: "Diary", in: "project", from: "Daily notes" }] },
  ]);
  const window = await following(phone);
  expect(window.now).toEqual({ databaseId: made[0]!.id, todaysId: null });
  const undo = (again: boolean) => client.session.undoTurn({ sessionId: chat.id, turn, again });
  await undo(false);
  expect(await client.dailyNotes.openToday()).toBeNull();
  await undo(true);
  expect(await client.dailyNotes.openToday()).toMatchObject({ parentId: made[0]!.id });
});

test("which Database keeps them is still known after a restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-daily-"));
  const clock = new Date(2026, 11, 28, 9);
  const running = async <T>(work: (on: WsClient) => Promise<T>) => {
    const started = await spawnServer([], { dataDir, clock });
    const connected = await connectClient(started);
    const result = await work(connected);
    connected.close();
    await started.stop();
    return result;
  };
  const note = await running(async ({ client }) => {
    const { id } = await client.project.add({ name: "Home" });
    await client.dailyNotes.keepIn({ projectId: id });
    return client.dailyNotes.openToday();
  });
  expect(await running(({ client }) => client.dailyNotes.openToday())).toEqual(note);
  rmSync(dataDir, { recursive: true, force: true });
});

test("a note is for a whole day, so it takes no time and no end", async () => {
  const { setDay, row, today, dayOf } = await kept();
  const note = await today();
  const before = await dayOf(note);
  const why = "A daily note is for a whole day";
  await expect(setDay(note, `${monday}T09:00`)).rejects.toThrow(why);
  await expect(setDay(await row(), "2027-05-01/2027-05-03")).rejects.toThrow(why);
  expect(await dayOf(note)).toBe(before);
});

test("a Template can hold any day, as it is the note of none", async () => {
  const { database, day, today, setDay, dayOf } = await kept();
  const { client } = loom;
  const note = await today();
  const place = { projectId, workspaceId: null, parentId: database.id };
  const template = await client.page.create({ ...place, title: "Weekday", template: true });
  await setDay(template, monday);
  expect(await dayOf(template)).toBe(monday);
  const values = { [day]: monday };
  const other = await client.page.create({ ...place, title: "Weekend", template: true, values });
  expect(await dayOf(other)).toBe(monday);
  // Back from the Trash it holds it still.
  await client.page.remove({ pageId: other.id });
  await client.trash.restore({ id: other.id });
  expect(await dayOf(other)).toBe(monday);

  // The day is the note's all the same.
  expect((await today()).id).toBe(note.id);
  const row = await client.page.create({ ...place, from: template.id });
  expect(await dayOf(row)).toBeUndefined();
  await expect(setDay(row, monday)).rejects.toThrow("has a note already");
});
