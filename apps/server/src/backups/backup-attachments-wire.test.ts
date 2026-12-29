// The Attachments of the backups, over the wire: a real server on its own data
// folder, with a clock the test sets. What it leaves beside its backups is looked at
// as the person would find it.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { attachmentUrl, type BackupStatus } from "@loom/contract";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { Device, PageWindow } from "../testing/page-window.ts";
import { change, picture, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let root: string;
let dataDir: string;
let undo: (() => Promise<void> | void)[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "loom-backup-attachments-"));
  dataDir = folder("data");
  undo = [];
});
afterEach(async () => {
  for (const step of undo.toReversed()) await step();
  rmSync(root, { recursive: true, force: true });
});

const day = (month: number, date: number, hour = 9) => new Date(2026, month - 1, date, hour);

function folder(name: string): string {
  const path = join(root, name);
  mkdirSync(path);
  return path;
}

async function start(clock: Date, where = dataDir): Promise<[SpawnedServer, WsClient]> {
  const server = await spawnServer(["--agent", "fake"], { dataDir: where, clock });
  undo.push(() => server.stop());
  return [server, await connect(server)];
}

async function connect(server: SpawnedServer): Promise<WsClient> {
  const connected = await connectClient(server);
  undo.push(connected.close);
  return connected;
}

async function status({ client }: WsClient): Promise<BackupStatus> {
  for await (const event of await client.backup.status()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended without a snapshot");
}

/** Adds a picture to a new Page. */
async function add(server: SpawnedServer, window: WsClient, content: string) {
  const id = await send(server, window, content);
  const { id: projectId } = await window.client.project.add({ name: content });
  const page = { projectId, workspaceId: null, parentId: null };
  const { id: pageId } = await window.client.page.create(page);
  await change(window, pageId, [picture(id, `${content}.png`)]);
  return { id, pageId };
}

const beside = () => join(dataDir, "backups");
const original = (id: string) => join(dataDir, "attachments", id);
const copies = (place: string) => join(place, "loom-attachments");
const kept = (where: string) => (existsSync(where) ? readdirSync(where).toSorted() : []);
const noted = () => JSON.parse(readFileSync(join(beside(), "backups.json"), "utf8"));
const newestIn = (place: string) =>
  readdirSync(place)
    .filter((name) => name.endsWith(".db"))
    .toSorted()
    .at(-1)!;

const stateOf = async ({ client }: WsClient, id: string) =>
  (await client.attachment.states({ ids: [id] }))[0]!.state;

test("each place has one copy of each, which goes with the last backup that names it", async () => {
  const [server, window] = await start(day(1, 5));
  const { client } = window;
  const second = folder("second");
  const stays = await add(server, window, "stays");
  const goes = await add(server, window, "goes");
  await client.backup.make();
  await client.backup.pickFolder({ folder: second });
  const both = [stays.id, goes.id].toSorted();
  for (const place of [beside(), second]) {
    await vi.waitFor(() => expect(kept(copies(place))).toEqual(both));
    // They were made in the server's time.
    for (const id of both) utimesSync(join(copies(place), id), day(1, 5), day(1, 5));
  }
  writeFileSync(join(copies(second), "notes.txt"), "the person's");

  await client.page.remove({ pageId: goes.pageId });
  await client.trash.deleteForGood({ ids: [goes.pageId] });
  // Each day something changes, so each day there is a backup: 7 daily, 4 weekly, 12 monthly.
  const next = async (date: Date) => {
    await server.setClock(date);
    await client.settings.update({ appearance: date.getDate() % 2 ? "dark" : "light" });
    await client.backup.make();
  };
  for (const date of [6, 20]) await next(day(1, date));
  for (const month of [2, 3, 6, 9, 12]) await next(day(month, 20));
  expect(kept(join(dataDir, "attachments"))).toEqual([stays.id]);
  // The one of January is still there, and needs it.
  expect(kept(copies(beside()))).toEqual(both);
  expect(kept(copies(second))).toEqual([...both, "notes.txt"].toSorted());

  await server.setClock(new Date(2027, 1, 3, 9));
  await client.settings.update({ appearance: "dark" });
  await client.backup.make();
  // One in the folder that doesn't say what it needs may need it, so there nothing goes.
  const unreadable = join(second, "loom-2025-01-05T08-00-00Z.db");
  writeFileSync(unreadable, "no database");
  for (let month = 3; month <= 24; month += 1) await next(new Date(2027, month - 1, 20, 9));
  await vi.waitFor(() => expect(kept(copies(beside()))).toEqual([stays.id]));
  expect(kept(copies(second))).toEqual([...both, "notes.txt"].toSorted());
  rmSync(unreadable);
  await next(new Date(2029, 0, 20, 9));
  expect(kept(copies(second))).toEqual([stays.id, "notes.txt"].toSorted());
});

test("in a folder picked before, they go with the last backup there that names them", async () => {
  const [server, window] = await start(day(1, 5));
  const { client } = window;
  const [first, second] = [folder("first"), folder("second")];
  const next = async (date: Date) => {
    await server.setClock(date);
    await client.settings.update({ appearance: date.getDate() % 2 ? "dark" : "light" });
    await client.backup.make();
  };
  const goes = await add(server, window, "goes");
  await client.backup.make();
  await client.backup.pickFolder({ folder: first });
  await vi.waitFor(() => expect(kept(copies(first))).toEqual([goes.id]));
  utimesSync(join(copies(first), goes.id), day(1, 5), day(1, 5));
  writeFileSync(join(copies(first), "notes.txt"), "the person's");
  await client.page.remove({ pageId: goes.pageId });
  await client.trash.deleteForGood({ ids: [goes.pageId] });
  await client.backup.pickFolder({ folder: second });

  // The day has a later backup, so the copy goes on the next. The picture is too new to go with it.
  await next(day(1, 5, 12));
  await next(day(1, 6));
  await vi.waitFor(() => expect(kept(first)).toEqual(["loom-attachments"]));
  expect(kept(copies(first))).toEqual([goes.id, "notes.txt"].toSorted());
  // Its disk is away for a day, with the folder it is mounted at still there.
  renameSync(first, `${first}-away`);
  mkdirSync(first);
  await next(day(1, 8));
  rmdirSync(first);
  renameSync(`${first}-away`, first);
  await next(day(1, 9));
  await vi.waitFor(() => expect(kept(copies(first))).toEqual(["notes.txt"]));
  await vi.waitFor(() => expect(Object.keys(noted().copied)).toEqual([second]));
});

test("in a folder picked before, one stays while a backup there names it", async () => {
  const [server, window] = await start(day(1, 5));
  const { client } = window;
  const first = folder("first");
  const { id } = await add(server, window, "stays");
  await client.backup.make();
  await client.backup.pickFolder({ folder: first });
  await vi.waitFor(() => expect(kept(copies(first))).toEqual([id]));
  utimesSync(join(copies(first), id), day(1, 5), day(1, 5));
  // One that another Loom keeps there names it too.
  const others = join(first, "loom-2026-01-04T08-00-00Z.db");
  copyFileSync(join(first, newestIn(first)), others);
  await client.backup.pickFolder({ folder: folder("second") });
  for (const date of [day(1, 5, 12), day(1, 6), day(1, 9), day(1, 20)]) {
    await server.setClock(date);
    await client.settings.update({ appearance: date.getHours() === 12 ? "dark" : "light" });
    await client.backup.make();
  }
  await vi.waitFor(() =>
    expect(kept(first)).toEqual(["loom-2026-01-04T08-00-00Z.db", "loom-attachments"]),
  );
  expect(kept(copies(first))).toEqual([id]);
});

test("a damaged or missing one is noticed at the daily look and on opening, and comes back", async () => {
  const [server, window] = await start(day(10, 1));
  const damaged = await add(server, window, "damaged");
  const missing = await add(server, window, "missing");
  const nowhere = await add(server, window, "nowhere");
  await window.client.backup.make();

  // The same size and the same time, as a failing disk leaves it: only reading it tells.
  utimesSync(original(damaged.id), day(9, 1), day(9, 1));
  expect(await stateOf(window, damaged.id)).toBe("here");
  writeFileSync(original(damaged.id), "damagex");
  utimesSync(original(damaged.id), day(9, 1), day(9, 1));
  await server.setClock(day(10, 2));
  await vi.waitFor(() => expect(readFileSync(original(damaged.id), "utf8")).toBe("damaged"));

  rmSync(original(missing.id));
  expect(await stateOf(window, missing.id)).toBe("here");
  expect(readFileSync(original(missing.id), "utf8")).toBe("missing");

  // Without one in a backup it is gone, and Loom says so.
  rmSync(original(nowhere.id));
  writeFileSync(join(copies(beside()), nowhere.id), "nowherx");
  expect(await stateOf(window, nowhere.id)).toBe("missing");
  const url = `${server.origin}${attachmentUrl(nowhere.id, "nowhere.png")}`;
  expect((await fetch(url, { headers: { cookie: server.cookie } })).status).toBe(404);
  // Added again, it is back on every Page that shows it.
  await send(server, window, "nowhere");
  expect(await stateOf(window, nowhere.id)).toBe("here");
});

test("a copy that spoiled is replaced within a month, while the original is good", async () => {
  const [server, window] = await start(day(10, 1));
  const { id } = await add(server, window, "beans");
  await window.client.backup.make();
  const copy = join(copies(beside()), id);
  writeFileSync(copy, "beanz");
  for (let date = 2; date <= 31; date += 1) {
    await server.setClock(day(10, date));
    await window.client.settings.update({ appearance: date % 2 ? "dark" : "light" });
    await window.client.backup.make();
  }
  expect(readFileSync(copy, "utf8")).toBe("beans");
});

test("a backup without its pictures says so", async () => {
  const [server, window] = await start(day(10, 1));
  await add(server, window, "beans");
  mkdirSync(beside(), { recursive: true });
  writeFileSync(copies(beside()), "in the way");
  await window.client.backup.make();
  expect((await status(window)).failure).toMatch(/^It is without some pictures and files\. /);
  rmSync(copies(beside()));
  await window.client.settings.update({ appearance: "dark" });
  await window.client.backup.make();
  expect((await status(window)).failure).toBeNull();
});

/** Connects again to the Loom that comes back from a restore. */
async function back(server: SpawnedServer): Promise<WsClient> {
  let connected: WsClient | undefined;
  await expect
    .poll(
      async () => {
        connected = await connect(server).catch(() => undefined);
        const soon = new Promise<null>((resolve) => setTimeout(resolve, 1_000, null));
        const now = connected && (await Promise.race([status(connected).catch(() => null), soon]));
        return !!now && now.doing === null && now.restoredAt !== null;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return connected!;
}

test("a restore brings them back, also on another computer from the person's folder", async () => {
  const [server, window] = await start(day(10, 1));
  const second = folder("second");
  await window.client.backup.pickFolder({ folder: second });
  const { id, pageId } = await add(server, window, "beans");
  await window.client.backup.make();
  const name = newestIn(beside());
  await vi.waitFor(() => expect(newestIn(second)).toBe(name));

  await window.client.page.remove({ pageId });
  await window.client.trash.deleteForGood({ ids: [pageId] });
  rmSync(join(dataDir, "attachments", id));
  await window.client.backup.restore({ name });
  const again = await back(server);
  expect(readFileSync(join(dataDir, "attachments", id), "utf8")).toBe("beans");
  expect(await stateOf(again, id)).toBe("here");

  const elsewhere = folder("elsewhere");
  const [other, empty] = await start(day(10, 2), elsewhere);
  await empty.client.backup.restore({ name, folder: second });
  const there = await back(other);
  expect(readFileSync(join(elsewhere, "attachments", id), "utf8")).toBe("beans");
  expect(await stateOf(there, id)).toBe("here");
});

test("one added while Loom stops for a restore is beside the backup of the present", async () => {
  // A backup that knows the picture, though no Page has it.
  const [server, window] = await start(day(1, 5));
  await send(server, window, "beans");
  await window.client.backup.make();
  const name = newestIn(beside());

  // Restored on another computer, later than what no Page has is kept.
  const elsewhere = folder("elsewhere");
  const [other, { client, ...rest }] = await start(day(3, 5), elsewhere);
  const { id: projectId } = await client.project.add({ name: "Kitchen" });
  const { id: pageId } = await client.page.create({ projectId, workspaceId: null, parentId: null });
  await client.backup.restore({ name, folder: beside() });
  const id = await send(other, { client, ...rest }, "beans");
  await change({ client, ...rest }, pageId, [picture(id, "beans.png")]);
  await back(other);

  const place = join(elsewhere, "backups");
  const present = new DatabaseSync(join(place, newestIn(place)), { readOnly: true });
  undo.push(() => present.close());
  expect(present.prepare("SELECT doc FROM pages").get()!.doc).toContain(id);
  expect(kept(copies(place))).toEqual([id]);
});

test("a restore brings back what a chat's messages came with, one across all Projects too", async () => {
  const [server, window] = await start(day(10, 1));
  const { client } = window;
  const { id: kitchen } = await client.project.add({ name: "Kitchen" });
  const sent: { chat: string; id: string }[] = [];
  for (const projectId of [kitchen, null]) {
    const id = await send(server, window, `for ${projectId}`);
    const attachments = [{ id, name: "note.txt" }];
    const { id: chat } = await client.session.create({ projectId, text: "Keep", attachments });
    // What is read of a chat is written down by then, its turn's end too.
    for (let read = 0; read < 2; read += 1) await AgentChat.of(window, { id: chat });
    sent.push({ chat, id });
  }
  const second = folder("second");
  await client.backup.make();
  await client.backup.pickFolder({ folder: second });
  const ids = sent.map(({ id }) => id).toSorted();
  await vi.waitFor(() => expect(kept(copies(second))).toEqual(ids));

  const elsewhere = folder("elsewhere");
  const [other, empty] = await start(day(10, 2), elsewhere);
  await empty.client.backup.restore({ name: newestIn(second), folder: second });
  const there = await back(other);
  for (const { chat, id } of sent) {
    expect(await stateOf(there, id)).toBe("here");
    // The agent that goes on with it still gets it.
    const attachment = attachmentUrl(id, "note.txt");
    const read = await (await AgentChat.of(there, { id: chat })).calls("read", { attachment });
    expect(read.text).toContain("for ");
    expect(read.isError).toBe(false);
  }
});

test("a picture that a window hadn't put into its Page yet goes into the restored one, and shows", async () => {
  const [server, window] = await start(day(10, 1));
  const { pageId } = await add(server, window, "beans");
  await window.client.backup.make();
  const name = newestIn(beside());
  // The file itself had arrived; the Page's change hadn't.
  const id = await send(server, window, "peas");
  const device = new Device();
  const open = new PageWindow(await connect(server), pageId, device);
  undo.push(() => open.sync.close());
  await vi.waitFor(() => expect(open.isOpen).toBe(true));
  open.line = "cut";
  open.insert(picture(id, "peas.png"));
  open.reload();

  await window.client.backup.restore({ name });
  const again = await back(server);
  device.sendGone(again, pageId);
  await vi.waitFor(() => expect([...device.kept]).toEqual([]));
  const shows = new PageWindow(again, pageId);
  undo.push(() => shows.sync.close());
  await vi.waitFor(() => expect(shows.isOpen).toBe(true));
  const names = shows.state.doc.children.flatMap(({ attrs }) => attrs["name"] ?? []);
  expect(names).toEqual(["beans.png", "peas.png"]);
  expect(await stateOf(again, id)).toBe("here");
  // It is in the next backup of that Loom.
  await again.client.backup.make();
  expect(kept(copies(beside()))).toContain(id);
});
