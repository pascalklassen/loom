// What a Date reminds of, over the wire and by a clock that is set by hand: to a phone with
// notifications on, and in an open Loom. When something is due is tested as a rule
// (`packages/databases/src/reminders.test.ts`).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page, PropertyType, Reminded, Reminder } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { startPushService, type PushService, type Subscriber } from "../testing/push-service.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let dataDir: string;
let service: PushService;
let subscriber: Subscriber;
let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
const at = (moment: string) => new Date(`${moment}:00`);
async function start(moment: string) {
  server = await spawnServer([], { dataDir, clock: at(moment) });
  loom = await connectClient(server);
}
async function quit() {
  loom.close();
  await server.stop();
}
beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "loom-reminders-"));
  service = await startPushService();
  subscriber = service.subscriber("phone");
  await start("2027-01-10T08:00");
  projectId = (await loom.client.project.add({ name: "House" })).id;
  const phone = await connectClient(server, { cookie: await signIn() });
  await phone.client.device.subscribePush(subscriber.subscription);
  phone.close();
});
afterEach(async () => {
  await quit();
  await service.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Signs a browser in through a sign-in link; returns its cookie. */
async function signIn(): Promise<string> {
  const { url } = await loom.client.device.link();
  const response = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin, "content-type": "application/json" },
    body: JSON.stringify({ code: url.split("#")[1] }),
  });
  return String(response.headers["set-cookie"]).split(";")[0]!;
}

const pushes = () => service.received.map((push) => subscriber.decrypt(push));
const titles = () => pushes().map(({ title }) => title);
/** What an open Loom shows. */
async function open(): Promise<Reminded[]> {
  for await (const event of await loom.client.reminder.open()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}
const shown = async () =>
  (await open()).map(({ day, rows }) => [day, ...rows.map(({ title }) => title)]);

const theDay: Reminder = { before: 0, at: "09:00" };
const theEvening: Reminder = { before: 1, at: "18:00" };

/** A Database of loans whose Date reminds, with a Status. */
async function loans(...remind: Reminder[]) {
  return loansIn({ projectId, workspaceId: null }, ...remind);
}
async function loansIn(
  place: { projectId: string; workspaceId: string | null },
  ...remind: Reminder[]
) {
  const { client } = loom;
  const database = await client.page.create({
    ...place,
    parentId: null,
    title: "Loans",
    database: true,
  });
  const databaseId = database.id;
  const add = async (name: string, type: PropertyType) =>
    (await client.database.addProperty({ databaseId, name, type })).property;
  const due = await add("Due", "date");
  const status = await add("Status", "status");
  const set = (reminders: Reminder[]) =>
    client.database.changeProperty({ databaseId, propertyId: due.id, remind: reminders });
  await set(remind);
  const fill = (row: Page, values: Record<string, string | null>) =>
    client.database.setValues({ rows: [{ page: row.id, values }] });
  return {
    database,
    ids: { due: due.id, status: status.id },
    set,
    done: (row: Page) =>
      fill(row, { [status.id]: status.options!.find(({ part }) => part === "done")!.id }),
    move: (row: Page, day: string | null) => fill(row, { [due.id]: day }),
    row: (title: string, day: string, more: { template?: true } = {}) =>
      client.page.create({
        ...place,
        parentId: databaseId,
        title,
        values: { [due.id]: day },
        ...more,
      }),
  };
}

test("on the day a row's reminder reaches the phone and an open Loom, once", async () => {
  const { row } = await loans(theDay);
  const books = await row("Return the books", "2027-01-10");
  await row("Return the records", "2027-01-12");
  await server.setClock(at("2027-01-10T08:59"));
  expect(await shown()).toEqual([]);
  await server.setClock(at("2027-01-10T09:00"));
  await vi.waitFor(() => expect(pushes()).toHaveLength(1));
  expect(pushes()[0]).toMatchObject({
    title: "Today: Return the books",
    body: "Loans",
    path: `/pages/${books.id}`,
  });
  // Until the end of its day, should the phone be off.
  expect(Number(service.received[0]!.headers["ttl"])).toBeGreaterThan(14 * 60 * 60);
  expect(await shown()).toEqual([["2027-01-10", "Return the books"]]);
  await server.setClock(at("2027-01-10T09:01"));
  await server.setClock(at("2027-01-10T20:00"));
  expect(titles()).toHaveLength(1);
});

test("the desktop app is told it too, and says when the person opened it", async () => {
  const { row } = await loans(theDay);
  const books = await row("Return the books", "2027-01-10");
  await server.setClock(at("2027-01-10T09:00"));
  const [told, ...others] = server.reminded;
  expect(told).toMatchObject({
    title: "Today: Return the books",
    body: "Loans",
    path: `/pages/${books.id}`,
  });
  expect(others).toEqual([]);
  expect(await open()).toMatchObject([{ id: told!.id }]);
  server.child.send({ type: "reminder-seen", id: told!.id });
  await vi.waitFor(async () => expect(await shown()).toEqual([]));
});

test("several at one moment are one message, which leads to their Database", async () => {
  const { database, row } = await loans(theEvening);
  await row("Books", "2027-01-11");
  await row("Records", "2027-01-11");
  await row("Films", "2027-01-11");
  await server.setClock(at("2027-01-10T18:00"));
  await vi.waitFor(() => expect(pushes()).toHaveLength(1));
  expect(pushes()[0]).toMatchObject({
    title: "3 for tomorrow",
    // In the order they have there: a new row is on top.
    body: "Films, Records, Books",
    path: `/pages/${database.id}`,
  });
  const [one] = await open();
  // Seen in one window it goes from all, and the day itself has a message of its own.
  await loom.client.reminder.seen({ id: one!.id });
  expect(await shown()).toEqual([]);
});

test("what was due while Loom was off is said at its start, unless its day is over", async () => {
  const { row } = await loans(theEvening);
  await row("Over", "2027-01-11");
  await row("Books", "2027-01-12");
  await quit();
  await start("2027-01-12T07:00");
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Books"]));
  expect(await shown()).toEqual([["2027-01-12", "Books"]]);
  // Another start says nothing twice, and shows what nobody has seen.
  await quit();
  await start("2027-01-12T07:05");
  expect(await shown()).toEqual([["2027-01-12", "Books"]]);
  expect(titles()).toHaveLength(1);
  // Three starts of a server.
}, 20_000);

test("a row whose day changes is reminded of anew, and what was said of the old one goes", async () => {
  const { row, move } = await loans(theDay);
  const books = await row("Books", "2027-01-10");
  await server.setClock(at("2027-01-10T09:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Books"]));
  await move(books, "2027-01-11");
  await vi.waitFor(async () => expect(await shown()).toEqual([]));
  await server.setClock(at("2027-01-11T09:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Books", "Today: Books"]));
  expect(await shown()).toEqual([["2027-01-11", "Books"]]);
});

test("one that is done isn't reminded of, and is shown no more once it is", async () => {
  const { row, done } = await loans(theDay);
  const books = await row("Books", "2027-01-10");
  const records = await row("Records", "2027-01-10");
  await done(books);
  await server.setClock(at("2027-01-10T09:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Records"]));
  await done(records);
  await vi.waitFor(async () => expect(await shown()).toEqual([]));
});

test("a reminder or a day that is set up after its time says nothing", async () => {
  const { row, set } = await loans(theDay);
  await server.setClock(at("2027-01-10T12:00"));
  await row("Books", "2027-01-10");
  await set([theDay, { before: 0, at: "11:00" }]);
  await server.setClock(at("2027-01-10T12:30"));
  // Nor the first of all, once there was none.
  await set([]);
  await server.setClock(at("2027-01-10T12:40"));
  await server.setClock(at("2027-01-10T14:00"));
  await set([{ before: 0, at: "13:00" }]);
  await server.setClock(at("2027-01-10T14:10"));
  expect(await shown()).toEqual([]);
  await set([{ before: 0, at: "15:00" }]);
  await server.setClock(at("2027-01-10T15:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Books"]));
});

test("a Date with a time is reminded of by minutes before it, anew once it is later", async () => {
  const { row, move } = await loans({ minutes: 30 });
  const dentist = await row("Dentist", "2027-01-10T14:30/2027-01-10T15:30");
  await row("A whole day", "2027-01-10");
  await server.setClock(at("2027-01-10T13:59"));
  expect(titles()).toEqual([]);
  await server.setClock(at("2027-01-10T14:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today, 14:30: Dentist"]));
  expect((await open())[0]!.rows).toEqual([{ id: dentist.id, title: "Dentist", at: "14:30" }]);

  await move(dentist, "2027-01-10T16:00");
  await vi.waitFor(async () => expect((await open())[0]!.rows[0]!.at).toBe("16:00"));
  await server.setClock(at("2027-01-10T15:30"));
  await vi.waitFor(() =>
    expect(titles()).toEqual(["Today, 14:30: Dentist", "Today, 16:00: Dentist"]),
  );
});

test("one Date reminds by itself, also where its Property reminds of nothing", async () => {
  const { row, done, move } = await loans();
  await row("Tomorrow's trip", "2027-01-11 -1dT18:00");
  const call = await row("Call", "2027-01-10");
  await row("Never", "2027-01-10T12:00");
  await row("As a Template", "2027-01-10T12:00 -30m", { template: true });
  // Set within the minute in which nothing was looked for yet.
  await move(call, "2027-01-10T09:00 -60m");
  await move(call, "2027-01-10T09:00 -10m");
  await server.setClock(at("2027-01-10T08:50"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today, 09:00: Call"]));
  await done(call);
  await vi.waitFor(async () => expect(await shown()).toEqual([]));
  await server.setClock(at("2027-01-10T18:00"));
  await vi.waitFor(() =>
    expect(titles()).toEqual(["Today, 09:00: Call", "Tomorrow: Tomorrow's trip"]),
  );
});

test("several with a time are said in its order", async () => {
  const { row } = await loans(theDay);
  await row("Dinner", "2027-01-10T19:00");
  await row("Dentist", "2027-01-10T14:30");
  await row("Water the plants", "2027-01-10");
  await server.setClock(at("2027-01-10T09:00"));
  await vi.waitFor(() =>
    expect(pushes()).toMatchObject([
      { title: "3 for today", body: "Water the plants, 14:30 Dentist, 19:00 Dinner" },
    ]),
  );
});

test("nothing for a closed Workspace", async () => {
  const { client } = loom;
  const { id } = await client.project.add({ path: await makeRepo() });
  const workspace = await client.workspace.create({ projectId: id, name: "Library" });
  const { row } = await loansIn({ projectId: id, workspaceId: workspace.id }, theDay);
  await row("Books", "2027-01-10");
  await row("Records", "2027-01-11");
  await server.setClock(at("2027-01-10T09:00"));
  expect(await shown()).toEqual([["2027-01-10", "Books"]]);
  // It is still being made.
  await vi.waitFor(() => client.workspace.close({ workspaceId: workspace.id }), 5000);
  await server.setClock(at("2027-01-11T09:00"));
  expect(await shown()).toEqual([]);
}, 20_000);

test("nothing for Templates, or what is in the Trash", async () => {
  const { client } = loom;
  const { database, row } = await loans(theDay);
  await row("A loan", "2027-01-10", { template: true });
  const gone = await row("Gone", "2027-01-10");
  await client.page.remove({ pageId: gone.id });
  await server.setClock(at("2027-01-10T09:00"));
  expect(await shown()).toEqual([]);

  await row("Books", "2027-01-11");
  await client.page.remove({ pageId: database.id });
  await server.setClock(at("2027-01-11T09:00"));
  expect(await shown()).toEqual([]);
  expect(titles()).toEqual([]);
});

test("a day that a Formula gives is reminded of, for as long as it is that day", async () => {
  const { database, row, move, ids } = await loans();
  const { client } = loom;
  const databaseId = database.id;
  const add = async (name: string, formula: string) =>
    (await client.database.addProperty({ databaseId, name, type: "formula", formula })).property;
  const back = await add("Take back", `{property:${ids.due}}-7`);
  const weeks = await add("Weeks", "2*3");
  const remind = (propertyId: string) =>
    client.database.changeProperty({ databaseId, propertyId, remind: [theDay] });
  await remind(back.id);
  await expect(
    client.database.changeProperty({ databaseId, propertyId: back.id, remind: [{ minutes: 5 }] }),
  ).rejects.toThrow("A Formula gives whole days");
  await expect(remind(weeks.id)).rejects.toThrow("Only a Date, or a Formula that gives one");
  const tent = await row("Tent", "2027-01-18");
  await row("Kettle", "2027-01-19");
  await server.setClock(at("2027-01-11T09:00"));
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Tent"]));
  expect(await shown()).toEqual([["2027-01-11", "Tent"]]);
  await move(tent, "2027-01-25");
  await vi.waitFor(async () => expect(await shown()).toEqual([]));
  // Also what was due while Loom was off.
  await quit();
  await start("2027-01-12T20:00");
  await vi.waitFor(() => expect(titles()).toEqual(["Today: Tent", "Today: Kettle"]));
});

test("only a Date reminds, at most five times, and its history says so", async () => {
  const { database, set } = await loans(theDay, theEvening);
  const { client } = loom;
  const databaseId = database.id;
  const { property } = await client.database.addProperty({ databaseId, type: "text" });
  await expect(
    client.database.changeProperty({ databaseId, propertyId: property.id, remind: [theDay] }),
  ).rejects.toThrow("Only a Date, or a Formula that gives one, reminds.");
  await expect(set(Array.from({ length: 6 }, () => theDay))).rejects.toThrow(
    "Input validation failed",
  );
  // A Version of its own, a while later.
  await server.setClock(at("2027-01-14T08:00"));
  const { changes } = await set([theDay, theEvening, theDay]);
  const newest = async () => (await client.page.versions({ pageId: databaseId }))[0]!.did;
  expect(changes).toEqual([]);
  const gone = await set([]);
  expect(await newest()).toEqual(["Due reminds of nothing anymore"]);
  await client.database.takeBack({ changes: gone.changes });
  await server.setClock(at("2027-01-18T08:00"));
  await set([theDay]);
  expect(await newest()).toEqual(["Due reminds on the day at 09:00"]);
  // An old Version has the reminders it had.
  await server.setClock(at("2027-01-22T08:00"));
  const versions = await client.page.versions({ pageId: databaseId });
  const back = { pageId: databaseId, versionId: versions.at(-1)!.id, emptying: {} };
  expect(await client.page.restore(back)).toMatchObject({ restored: true, left: [] });
  const both = (await client.page.versions({ pageId: databaseId }))[0]!;
  const opened = await client.page.version({ pageId: databaseId, versionId: both.id });
  expect(opened.content.setup!.properties[0]!.remind).toEqual([theDay, theEvening]);
});
