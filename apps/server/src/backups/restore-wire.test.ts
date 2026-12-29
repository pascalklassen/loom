// Going back to a backup, over the wire: a real server on its own data folder,
// with real repositories and Worktrees. What it leaves on disk is looked at as
// the person would find it.

import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BackupStatus, DatabaseSnapshot, LiveEvent, Workspace } from "@loom/contract";
import type { Unsent } from "@loom/pages";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { WebSocket } from "ws";
import { runGit } from "../git/git-runner.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Device, PageWindow } from "../testing/page-window.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

// Every restore restarts a real server, which takes its time on a busy machine.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

type Client = WsClient["client"];

let root: string;
let dataDir: string;
let undo: (() => Promise<void> | void)[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "loom-restore-"));
  dataDir = join(root, "data");
  mkdirSync(dataDir);
  undo = [];
});
afterEach(async () => {
  for (const step of undo.toReversed()) await step();
  rmSync(root, { recursive: true, force: true });
});

const day = (month: number, date: number, hour = 9) => new Date(2026, month - 1, date, hour);

async function start(
  clock: Date,
  { where = dataDir } = {},
): Promise<[server: SpawnedServer, client: Client]> {
  const args = ["--agent", "fake", "--worktree-root", join(root, "worktrees")];
  const server = await spawnServer(args, { dataDir: where, clock });
  undo.push(() => server.stop());
  return [server, await connect(server)];
}

async function connect(server: SpawnedServer, cookie?: string): Promise<Client> {
  const { client, close } = await connectClient(server, cookie ? { cookie } : {});
  undo.push(close);
  return client;
}

/** The first event of a live stream, which holds everything. */
async function snapshot<S>(events: Promise<AsyncIterable<LiveEvent<S, unknown>>>): Promise<S> {
  for await (const event of await events) if (event.type === "snapshot") return event.data;
  throw new Error("The stream ended without a snapshot");
}

const status = (client: Client): Promise<BackupStatus> => snapshot(client.backup.status());

/** What a client can see of Loom, but for when it last went back to a backup. */
const everything = async (from: Client) => {
  const sessions = await snapshot(from.session.list());
  const pages = await snapshot(from.page.list());
  return {
    projects: await snapshot(from.project.list()),
    sessions,
    chats: await Promise.all(
      sessions.map(({ id }) => snapshot(from.session.subscribe({ sessionId: id }))),
    ),
    workspaces: await snapshot(from.workspace.list()),
    pages,
    texts: await Promise.all(
      pages.map(async ({ id }) => {
        const { restoredAt: _, ...text } = await snapshot(from.page.subscribe({ pageId: id }));
        return text;
      }),
    ),
    settings: await snapshot(from.settings.get()),
  };
};

/** Types `text` at the start of a Page whose text is at `version`. */
const typeIn = (client: Client, pageId: string, version: number, text: string) =>
  client.page.write({
    pageId,
    client: "a window",
    version,
    steps: [{ stepType: "replace", from: 1, to: 1, slice: { content: [{ type: "text", text }] } }],
  });

/** Restores, and connects again to the Loom that comes back. */
async function restore(
  server: SpawnedServer,
  client: Client,
  input: { name: string; folder?: string },
): Promise<[Client, BackupStatus]> {
  const before = (await status(client)).restoredAt;
  expect(await client.backup.restore(input)).toMatchObject({ doing: "restoring" });
  return back(server, ({ restoredAt }) => restoredAt !== before);
}

/** Connects again once Loom has restarted, which `sign` tells from its status. */
async function back(
  server: SpawnedServer,
  sign: (status: BackupStatus) => boolean,
): Promise<[Client, BackupStatus]> {
  let found: [Client, BackupStatus] | null = null;
  await expect
    .poll(
      async () => {
        const asked = connect(server)
          .then(async (again): Promise<[Client, BackupStatus]> => [again, await status(again)])
          .catch(() => null);
        // A connection the restart cuts off never answers, whether it was open by then or not.
        const soon = new Promise<null>((resolve) => setTimeout(resolve, 2_000, null));
        const answer = await Promise.race([asked, soon]);
        if (answer && answer[1].doing !== "restoring" && sign(answer[1])) found = answer;
        return found !== null;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  return found!;
}

const beside = () => join(dataDir, "backups");
const backupsIn = (where: string) =>
  existsSync(where)
    ? readdirSync(where)
        .filter((name) => name.endsWith(".db"))
        .toSorted()
    : [];
const newestIn = (where: string) => backupsIn(where).at(-1)!;

/** A new, empty folder. */
function folder(name: string): string {
  const path = join(root, name);
  mkdirSync(path);
  return path;
}

async function repository(name: string): Promise<string> {
  const repo = await makeRepo(name);
  undo.push(() => rmSync(dirname(repo), { recursive: true, force: true }));
  return repo;
}

const idle = (client: Client, id: string) =>
  expect
    .poll(async () => (await snapshot(client.session.list())).find((each) => each.id === id)?.state)
    .toBe("idle");

/** A Workspace without an agent, once it is open. */
async function openWorkspace(client: Client, projectId: string, name: string): Promise<Workspace> {
  const { id } = await client.workspace.create({ projectId, name });
  return isOpen(client, id);
}

async function isOpen(client: Client, id: string): Promise<Workspace> {
  const find = async () => (await snapshot(client.workspace.list())).find((one) => one.id === id)!;
  await expect.poll(async () => (await find()).state, { timeout: 10_000 }).toBe("open");
  return find();
}

const git = async (cwd: string, ...args: string[]) =>
  (await runGit(args, { cwd, kind: "read" })).stdout;

/** All of a repository a restore could spoil: its branches, its Worktrees and their files. */
async function repositoryState(repo: string, folders: string[]) {
  return {
    branches: await git(repo, "for-each-ref"),
    worktrees: await git(repo, "worktree", "list", "--porcelain"),
    files: await Promise.all(
      folders.map((path) => git(path, "status", "--porcelain", "--untracked-files=all")),
    ),
  };
}

test("a restore brings back all of Loom as it was, and keeps the present in a backup", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await repository("kept-safe");
  const project = await client.project.add({ path: repo });
  await client.project.add({ name: "No code yet" });
  await client.settings.update({ appearance: "dark", favourites: [`project:${project.id}`] });
  const chat = await client.session.create({ projectId: project.id, text: "Remember the milk" });
  await idle(client, chat.id);
  await openWorkspace(client, project.id, "Half done");
  const page = await client.page.create({
    projectId: project.id,
    workspaceId: null,
    parentId: null,
  });
  expect(await typeIn(client, page.id, 0, "Beans")).toEqual({ accepted: true });
  await client.backup.make();
  const name = newestIn(beside());
  const wentIn = await everything(client);

  await server.setClock(day(12, 3));
  await client.settings.update({ appearance: "light", favourites: [] });
  await client.session.send({ sessionId: chat.id, text: "And the bread" });
  await idle(client, chat.id);
  await client.project.update({ id: project.id, name: "Renamed" });
  await client.project.add({ name: "Later" });
  expect(await typeIn(client, page.id, 1, "No ")).toEqual({ accepted: true });
  await client.page.create({ projectId: project.id, workspaceId: null, parentId: null });
  const before = await everything(client);

  const [again, now] = await restore(server, client, { name });
  expect(await everything(again)).toEqual(wentIn);
  expect(now).toMatchObject({
    doing: null,
    trouble: null,
    restoreFailure: null,
    restored: { madeAt: expect.any(Number), closed: 0, worktrees: [], damagedFile: null },
  });

  // The present was backed up first, so there is a way back from the way back.
  const [forth] = await restore(server, again, { name: newestIn(beside()) });
  const present = await everything(forth);
  // Up to the last thing in it: the chat's agent ended as Loom stopped.
  const last = present.chats[0]!.entries.pop();
  expect(last!.event).toEqual({ type: "ended" });
  expect(present).toEqual(before);
});

test("what is written until Loom stops for a restore is in the backup of the present", async () => {
  const [server, client] = await start(day(12, 1));
  const project = await client.project.add({ name: "Notes" });
  const page = await client.page.create({
    projectId: project.id,
    workspaceId: null,
    parentId: null,
  });
  await client.backup.make();
  const name = newestIn(beside());

  // Someone types without a pause, until Loom takes no more.
  let accepted = 0;
  const typing = (async () => {
    for (;;) {
      const answer = await Promise.race([
        typeIn(client, page.id, accepted, "x").catch(() => null),
        new Promise<null>((resolve) => setTimeout(resolve, 3_000, null)),
      ]);
      if (!answer?.accepted) return;
      accepted += 1;
    }
  })();
  await expect.poll(() => accepted).toBeGreaterThan(0);
  const { restoredAt } = await (await connect(server)).backup.restore({ name });
  const atRestoring = accepted;
  await typing;
  expect(accepted).toBeGreaterThan(atRestoring);
  const [again] = await back(server, (now) => now.restoredAt !== restoredAt);
  expect((await everything(again)).texts[0]!.version).toBe(0);

  const [forth] = await restore(server, again, { name: newestIn(beside()) });
  // The last one may have been taken in without an answer.
  expect([accepted, accepted + 1]).toContain((await everything(forth)).texts[0]!.version);
});

/** A Page with a window on it, and a backup from when it said `words`. */
async function backedUpPage(words: string) {
  const [server, client] = await start(day(12, 1));
  const project = await client.project.add({ name: "Notes" });
  const { id } = await client.page.create({
    projectId: project.id,
    workspaceId: null,
    parentId: null,
    title: "Shopping",
  });
  const open = async (device = new Device()) => {
    const connected = await connectClient(server);
    const window = new PageWindow(connected, id, device);
    undo.push(connected.close, () => window.sync.close());
    await vi.waitFor(() => expect(window.isOpen).toBe(true));
    return window;
  };
  const says = (text: string) =>
    vi.waitFor(async () => expect((await open()).text).toBe(text), { timeout: 8_000 });
  const device = new Device();
  const window = await open(device);
  window.type(words);
  await says(words);
  await client.backup.make();
  await server.setClock(day(12, 2));
  return { server, client, id, open, says, device, window, name: newestIn(beside()) };
}

/** Calls go through, and nothing of what changes comes: a page's calls have a way of their own. */
function hearsNothing(connection: WsClient): WsClient {
  const { client } = connection;
  const page = new Proxy(client.page, {
    get: (pages, name) =>
      name === "subscribe" ? () => new Promise(() => {}) : Reflect.get(pages, name),
  });
  const deaf = new Proxy(client, {
    get: (all, name) => (name === "page" ? page : Reflect.get(all, name)),
  });
  return { ...connection, client: deaf };
}

test("what a window hadn't sent goes into the restored Page, and what Loom had taken stays in the backup of the present", async () => {
  const { server, client, id, says, device, window, name } = await backedUpPage("Bread");
  window.type(", milk");
  await says("Bread, milk");
  // On its way as the connection goes: Loom has it, and the window can't know.
  window.line = "answers-lost";
  const { connection } = window;
  window.connection = hearsNothing(await connectClient(server));
  undo.push(window.connection.close);
  const closed = once(connection.socket, "close");
  connection.close();
  await closed;
  window.type(", eggs");
  await says("Bread, milk, eggs");
  window.line = "cut";
  window.type(", tea");
  window.reload();
  const kept = new Map(device.kept);
  const [{ restoredAt: before }] = device.unsent as [Unsent];

  const [again, now] = await restore(server, client, { name });
  // By this a device tells a Page that isn't in the backup from one that was deleted.
  expect([before, now.restoredAt]).toEqual([null, expect.any(Number)]);
  const present = newestIn(beside());
  await says("Bread");
  const connected = await connectClient(server);
  undo.push(connected.close);
  device.sendGone(connected, id);
  // That Loom had the eggs only the backup of the present knows.
  await says("Bread, eggs, tea");
  await vi.waitFor(() => expect([...device.kept]).toEqual([]));

  // The same device, had it come back only after the way back.
  await restore(server, again, { name: present });
  await says("Bread, milk, eggs");
  for (const [key, unsent] of kept) device.kept.set(key, unsent);
  const last = await connectClient(server);
  undo.push(last.close);
  device.sendGone(last, id);
  await says("Bread, milk, eggs, tea");
});

test("a window that was open all along goes on from the restored Page, however many changes that has by then", async () => {
  const { server, client, id, open, says, window, name } = await backedUpPage("Bread");
  window.type(", milk");
  window.retitle("Groceries");
  await says("Bread, milk");
  window.line = "cut";
  const [again] = await restore(server, client, { name });
  // As many changes as the window has seen, and others.
  const other = await open();
  expect(other.title).toBe("Shopping");
  other.putCaret(1);
  other.type("Seeds ");
  await says("Seeds Bread");
  expect((await everything(again)).texts[0]!.version).toBe("Bread, milk".length);

  window.type(" and tea");
  window.connection = await connectClient(server);
  undo.push(window.connection.close);
  window.line = "good";
  await vi.waitFor(() => expect(window.text).toBe(other.text), { timeout: 10_000 });
  await says("Seeds Bread and tea");
  expect(window.text).toBe("Seeds Bread and tea");
  expect(window.title).toBe("Shopping");
  await again.page.update({ pageId: id, client: "test", title: "Garden" });
  await vi.waitFor(() => expect(window.title).toBe("Garden"));
});

test("Loom comes back from a restore while clients go on connecting", async () => {
  const [server, client] = await start(day(12, 1));
  await client.project.add({ name: "Notes" });
  await client.backup.make();
  const cookie = await signIn(server);
  const { restoredAt } = await client.backup.restore({ name: newestIn(beside()) });
  let trying = true;
  undo.push(() => void (trying = false));
  // As every open tab does, once it has lost the connection.
  const knock = () => {
    if (!trying) return;
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, {
      headers: { cookie, origin: server.origin },
    });
    socket.on("error", () => {});
    setTimeout(knock, 1);
  };
  knock();
  const [, now] = await back(server, (state) => state.restoredAt !== restoredAt);
  expect(now).toMatchObject({ doing: null, restoreFailure: null });
});

test("no folder and no branch is touched, and Worktrees the backup doesn't know are listed once", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await repository("shop");
  const project = await client.project.add({ path: repo });
  const stays = await openWorkspace(client, project.id, "Stays open");
  const goes = await openWorkspace(client, project.id, "Closed later");
  await client.backup.make();
  const name = newestIn(beside());

  await server.setClock(day(12, 3));
  writeFileSync(join(stays.worktree!.path, "half-done.txt"), "not committed");
  await client.workspace.close({ workspaceId: goes.id });
  const newer = await openWorkspace(client, project.id, "Made since");
  writeFileSync(join(newer.worktree!.path, "new.txt"), "not committed either");
  const second = await repository("added-since");
  const later = await client.project.add({ path: second });
  const elsewhere = await openWorkspace(client, later.id, "In a Project made since");
  const folders = [stays, newer, elsewhere].map(({ worktree }) => worktree!.path);
  const look = async () => [
    await repositoryState(repo, folders.slice(0, 2)),
    await repositoryState(second, folders.slice(2)),
  ];
  const before = await look();

  const [again, now] = await restore(server, client, { name });
  expect(await look()).toEqual(before);
  const workspaces = await snapshot(again.workspace.list());
  expect(workspaces.map(({ title, state }) => [title, state]).toSorted()).toEqual([
    ["Closed later", "closed"],
    ["Stays open", "open"],
  ]);
  expect(now.restored).toMatchObject({ closed: 1 });
  expect(now.restored!.worktrees.toSorted((a, b) => a.path.localeCompare(b.path))).toEqual(
    [newer, elsewhere]
      .map(({ worktree }) => ({ path: worktree!.path, branch: worktree!.branch }))
      .toSorted((a, b) => a.path.localeCompare(b.path)),
  );

  // Listed until the person has seen them, over a restart too, and then never again.
  await server.stop();
  const [, third] = await start(day(12, 4));
  expect((await status(third)).restored).toEqual(now.restored);
  expect(await third.backup.dismissRestored()).toMatchObject({ restored: null });
  expect(await status(third)).toMatchObject({ restored: null, restoredAt: now.restoredAt });
});

test("a Workspace whose Worktree is gone puts its Task back, and one that is there doesn't", async () => {
  const [server, client] = await start(day(12, 1));
  const project = await client.project.add({ path: await repository("shop") });
  const place = { projectId: project.id, workspaceId: null, parentId: null };
  const jobs = await client.page.create({ ...place, title: "Jobs", database: true });
  await client.database.addProperty({ databaseId: jobs.id, name: "State", type: "status" });
  const startedFrom = async (title: string) => {
    const { id: pageId } = await client.page.create({ ...place, parentId: jobs.id, title });
    const { id } = await client.workspace.create({
      projectId: project.id,
      source: { kind: "page", pageId },
    });
    return isOpen(client, id);
  };
  await startedFrom("Stays open");
  const goes = await startedFrom("Closed later");
  await client.backup.make();
  const name = newestIn(beside());
  await client.workspace.close({ workspaceId: goes.id });

  const [again, now] = await restore(server, client, { name });
  expect(now.restored).toMatchObject({ closed: 1 });
  const { setup, rows } = await snapshot<DatabaseSnapshot>(
    again.database.subscribe({ databaseId: jobs.id }),
  );
  const { id, options } = setup.properties.find(({ type }) => type === "status")!;
  const titles = new Map((await snapshot(again.page.list())).map((page) => [page.id, page.title]));
  const states = rows.map(({ page, values }) => [
    titles.get(page),
    options!.find((option) => option.id === values[id])?.name,
  ]);
  expect(Object.fromEntries(states)).toEqual({
    "Stays open": "In progress",
    "Closed later": "To do",
  });
  const workspaces = await snapshot(again.workspace.list());
  expect(
    workspaces.map(({ title, state, putsTaskBack }) => [title, state, putsTaskBack]).toSorted(),
  ).toEqual([
    ["Closed later", "closed", undefined],
    ["Stays open", "open", true],
  ]);
});

/** A copy of a backup in a folder of its own, changed by `change`. */
function changedBackup(name: string, change: (db: DatabaseSync) => void): string {
  const where = mkdtempSync(join(root, "changed-"));
  copyFileSync(join(beside(), name), join(where, name));
  const db = new DatabaseSync(join(where, name));
  change(db);
  db.close();
  return where;
}

test("a Worktree that was being made or removed in the backup stays where it is today", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await repository("shop");
  const project = await client.project.add({ path: repo });
  const closing = await openWorkspace(client, project.id, "Was closing");
  const creating = await openWorkspace(client, project.id, "Was being made");
  await client.backup.make();
  const name = newestIn(beside());
  const where = changedBackup(name, (db) => {
    db.exec(`
      UPDATE worktrees SET state = 'removing' WHERE path LIKE '%was-closing';
      UPDATE workspaces SET state = 'closing' WHERE title = 'Was closing';
      UPDATE worktrees SET state = 'creating' WHERE path LIKE '%was-being-made';
      UPDATE workspaces SET state = 'creating', worktree_id = NULL WHERE title = 'Was being made';
    `);
  });
  const folders = [closing, creating].map(({ worktree }) => worktree!.path);
  for (const path of folders) writeFileSync(join(path, "work.txt"), "not committed");
  const before = await repositoryState(repo, folders);

  const [again, now] = await restore(server, client, { name, folder: where });
  await expect
    .poll(async () =>
      Object.fromEntries(
        (await snapshot(again.workspace.list())).map(({ title, state }) => [title, state]),
      ),
    )
    .toEqual({ "Was closing": "close-failed", "Was being made": "failed" });
  expect(await repositoryState(repo, folders)).toEqual(before);
  expect(now.restored?.worktrees).toEqual([
    { path: creating.worktree!.path, branch: creating.worktree!.branch },
  ]);
});

/** Signs a browser in, and returns its cookie. */
async function signIn(server: SpawnedServer): Promise<string> {
  const code = await server.loginCode();
  const { headers } = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin, "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  return String(headers["set-cookie"]).split(";")[0]!;
}

test("who is signed in stays as it is today: no one is let back in, and no one thrown out", async () => {
  const [server, client] = await start(day(12, 1));
  const lost = await signIn(server);
  await client.backup.make();
  const name = newestIn(beside());
  const [device] = await snapshot(client.device.list());
  await client.device.revoke({ id: device!.id });
  const phone = await signIn(server);

  await restore(server, await connect(server, phone), { name });
  await connect(server, phone);
  await expect(connect(server, lost)).rejects.toThrow(/401/);

  // Nor who is signed out while Loom already stops for a restore.
  const here = await connect(server);
  const [last] = await snapshot(here.device.list());
  const { restoredAt } = await here.backup.restore({ name });
  await here.device.revoke({ id: last!.id });
  await back(server, (now) => now.restoredAt !== restoredAt);
  await expect(connect(server, phone)).rejects.toThrow(/401/);
});

test("a backup that doesn't fit is refused with why, and nothing changes", async () => {
  const [server, client] = await start(day(12, 1));
  await client.project.add({ name: "Kept" });
  await client.backup.make();
  const name = newestIn(beside());
  const before = await everything(client);
  const refused = (input: { name: string; folder?: string }, message: RegExp | string) =>
    expect(client.backup.restore(input)).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringMatching(message),
    });

  const newer = changedBackup(name, (db) => db.exec("PRAGMA user_version = 9999"));
  await refused(
    { name, folder: newer },
    "This backup is from a newer Loom, and this one can't read all of it. Update Loom, then restore it.",
  );
  const damaged = folder("damaged");
  writeFileSync(join(damaged, name), "not a database at all, whatever its name says");
  await refused({ name, folder: damaged }, /^This backup is damaged/);
  await refused({ name: "../loom.db" }, /isn't there any more/);
  await refused({ name: "loom-2020-01-01T00-00-00Z.db" }, /isn't there any more/);
  await refused({ name, folder: join(root, "nowhere") }, /^There's no folder at /);

  // No backup of the present, no restore: here because its notes can't be written.
  await client.settings.update({ appearance: "dark" });
  const changed = await everything(client);
  expect(changed).not.toEqual(before);
  const notes = join(beside(), "backups.json");
  rmSync(notes);
  mkdirSync(join(notes, "in the way"), { recursive: true });
  await expect(client.backup.restore({ name })).rejects.toMatchObject({
    code: "CONFLICT",
    message: expect.stringMatching(/^Loom couldn't back up the present first, so it changed/),
  });
  expect(await everything(client)).toEqual(changed);
  expect(readdirSync(dataDir).filter((file) => file.includes("restoring"))).toEqual([]);

  // Loom goes on, and the next try works.
  rmSync(notes, { recursive: true });
  const [again] = await restore(server, client, { name });
  expect(await everything(again)).toEqual(before);
});

test("a backup is looked up in both places, and in any folder", async () => {
  const [server, client] = await start(day(12, 1));
  await client.backup.make();
  const second = folder("other-disk");
  await client.backup.pickFolder({ folder: second });
  const shared = newestIn(second);
  await client.settings.update({ appearance: "dark" });
  await server.setClock(day(12, 2));
  rmSync(join(second, newestIn(second)));
  copyFileSync(join(second, shared), join(second, "loom-2025-06-01T08-00-00Z.db"));
  writeFileSync(join(second, "holiday.jpg"), "");

  const { backups, problem } = await client.backup.list();
  expect(problem).toBeNull();
  expect(backups.map(({ name, places }) => [name, places])).toEqual([
    [newestIn(beside()), ["beside"]],
    [shared, ["beside", "second-copy"]],
    ["loom-2025-06-01T08-00-00Z.db", ["second-copy"]],
  ]);
  expect(backups[0]!.size).toBeGreaterThan(10_000);

  expect(await client.backup.look({ folder: second })).toEqual({
    folder: second,
    backups: backups.slice(1).map(({ places: _places, ...backup }) => backup),
  });
  rmSync(second, { recursive: true });
  expect(await client.backup.list()).toMatchObject({
    backups: [{ places: ["beside"] }, { places: ["beside"] }],
    problem: "The folder isn't there. Is its disk connected?",
  });
});

test("agents and Checks at work are stopped, and show as cut off", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await repository("busy");
  const project = await client.project.add({ path: repo });
  const node = JSON.stringify(process.execPath);
  await client.project.update({
    id: project.id,
    checkCommand: `${node} -e "setInterval(() => {}, 1000)"`,
  });
  const workspace = await openWorkspace(client, project.id, "Checked");
  await client.workspace.runCheck({ workspaceId: workspace.id });
  const chat = await client.session.create({ projectId: project.id, text: "approve" });
  await expect
    .poll(async () => (await snapshot(client.session.list()))[0]?.state)
    .toBe("needs-you");
  await client.backup.make();

  const [again] = await restore(server, client, { name: newestIn(beside()) });
  const { sessions, workspaces } = await everything(again);
  expect(sessions).toMatchObject([{ id: chat.id, state: "interrupted" }]);
  await expect
    .poll(async () => (await snapshot(again.workspace.list()))[0]?.check?.state)
    .toBe("stopped");
  expect(workspaces).toMatchObject([{ id: workspace.id, state: "open" }]);
});

test("a restore waits for a Workspace that is being made", async () => {
  const [server, client] = await start(day(12, 1));
  const repo = await repository("slow");
  const project = await client.project.add({ path: repo });
  await client.backup.make();
  const name = newestIn(beside());
  // Git runs it once the Worktree is there, and waits for it.
  writeFileSync(join(repo, ".git", "hooks", "post-checkout"), "#!/bin/sh\nsleep 2\n", {
    mode: 0o755,
  });
  const making = openWorkspace(client, project.id, "Slow one");
  await expect
    .poll(async () => (await snapshot(client.workspace.list()))[0]?.state)
    .toBe("creating");
  await expect(client.backup.restore({ name })).rejects.toMatchObject({
    code: "CONFLICT",
    message: "The Workspace “Slow one” is being made. Restore the backup once that is done.",
  });
  const made = await making;
  const [, now] = await restore(server, client, { name });
  expect(now.restored?.worktrees).toEqual([
    { path: made.worktree!.path, branch: made.worktree!.branch },
  ]);
});

/** The data folder of a Loom that has a Project, and a backup of each of two days. */
async function twoDays(): Promise<{ backups: string[]; second: string }> {
  const [server, client] = await start(day(12, 1));
  const second = folder("other-disk");
  await client.project.add({ name: "First" });
  await client.backup.make();
  await client.backup.pickFolder({ folder: second });
  await server.setClock(day(12, 2, 8));
  await client.project.add({ name: "Second" });
  await server.setClock(day(12, 2));
  await server.stop();
  return { backups: backupsIn(beside()).slice(-2), second };
}

const database = () => join(dataDir, "loom.db");
const projectsOf = async (client: Client) =>
  (await snapshot(client.project.list())).map(({ name }) => name);

test("a damaged database opens on the newest backup that opens, and is kept", async () => {
  const { backups, second } = await twoDays();
  const [older, newest] = backups as [string, string];
  // Neither copy of the newest backup is good any more.
  for (const place of [beside(), second]) writeFileSync(join(place, newest), "worn out");
  const spoilt = readFileSync(database());
  spoilt.fill(0xff, 0, 4096);
  writeFileSync(database(), spoilt);

  const [server, client] = await start(day(12, 3));
  const found = await status(client);
  expect(found).toMatchObject({
    trouble: {
      kind: "damaged",
      file: database(),
      why: expect.stringMatching(/not a database/),
      offer: { name: older, size: expect.any(Number) },
      noOffer: null,
    },
  });
  // Nothing else is there to be asked, or to be written to.
  await expect(client.project.add({ name: "Lost" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(client.backup.make()).rejects.toMatchObject({ code: "CONFLICT" });
  await expect(client.backup.startEmpty()).rejects.toMatchObject({ code: "CONFLICT" });
  expect(readFileSync(database())).toEqual(spoilt);

  const browser = await signIn(server);
  const [again, now] = await restore(server, await connect(server, browser), { name: older });
  expect(await projectsOf(again)).toEqual(["First"]);
  expect(now).toMatchObject({ trouble: null, restored: { damagedFile: expect.any(String) } });
  expect(readFileSync(now.restored!.damagedFile!)).toEqual(spoilt);
  await connect(server, browser);
});

test("with a damaged database, the Worktrees that are there are found where they lie", async () => {
  const [server, client] = await start(day(12, 1));
  await client.backup.make();
  const repo = await repository("shop");
  const project = await client.project.add({ path: repo });
  const { worktree } = await openWorkspace(client, project.id, "Not in the backup");
  await server.stop();
  writeFileSync(database(), "nothing SQLite knows");

  const [damaged, page] = await start(day(12, 1, 10));
  const { trouble } = await status(page);
  const [, now] = await restore(damaged, page, { name: trouble!.offer!.name });
  expect(now.restored?.worktrees).toEqual([{ path: worktree!.path, branch: worktree!.branch }]);
});

test("a database that is gone, or empty, isn't replaced by an empty Loom while there are backups", async () => {
  const { backups, second } = await twoDays();
  rmSync(database());
  const [server, client] = await start(day(12, 3));
  expect(await status(client)).toMatchObject({
    trouble: { kind: "missing", why: null, offer: { name: backups[1] } },
  });
  expect(existsSync(database())).toBe(false);
  await server.stop();

  // Nor when only the second copy is left, or only the note that there is one.
  rmSync(join(beside(), backups[0]!));
  rmSync(join(beside(), backups[1]!));
  writeFileSync(database(), "");
  const [server2, client2] = await start(day(12, 4));
  expect(await status(client2)).toMatchObject({
    trouble: { kind: "damaged", why: "There is nothing in it.", offer: { name: backups[1] } },
  });
  await server2.stop();
  rmSync(second, { recursive: true });
  const [server3, client3] = await start(day(12, 5));
  expect((await status(client3)).trouble).toMatchObject({
    offer: null,
    noOffer: "Loom found no backup. The folder isn't there. Is its disk connected?",
  });

  // Only the person can start empty then, and the browser they ask from stays signed in.
  const browser = await signIn(server3);
  expect(await (await connect(server3, browser)).backup.startEmpty()).toMatchObject({
    doing: "restoring",
  });
  const [empty, now] = await back(server3, ({ trouble }) => trouble === null);
  expect(now).toMatchObject({ restored: null, restoredAt: null });
  expect(await projectsOf(empty)).toEqual([]);
  await connect(server3, browser);
});

test("a new computer's empty Loom starts from a backup in any folder", async () => {
  const { backups, second } = await twoDays();
  const fresh = folder("new-computer");
  const [server, client] = await start(day(12, 3), { where: fresh });
  expect((await status(client)).trouble).toBeNull();
  const found = await client.backup.look({ folder: second });
  expect(found.backups.map(({ name }) => name)).toEqual(backups.toReversed());

  const [again] = await restore(server, client, { name: backups[1]!, folder: second });
  expect(await projectsOf(again)).toEqual(["First", "Second"]);
});

test("a database damaged where Loom hasn't read yet doesn't keep it from going back", async () => {
  const [first, client0] = await start(day(12, 1));
  await client0.project.add({ name: "Kept" });
  await client0.backup.make();
  const name = newestIn(beside());
  await first.stop();
  spoilAnIndex(database());

  const [server, client] = await start(day(12, 1, 10));
  expect((await status(client)).trouble).toBeNull();
  const [again, now] = await restore(server, client, { name });
  expect(await projectsOf(again)).toEqual(["Kept"]);
  expect(existsSync(now.restored!.damagedFile!)).toBe(true);
  // The restored one can be backed up again.
  expect(await again.backup.make()).toMatchObject({ failure: null });
});

/** Writes over a page of the database that Loom doesn't read by itself. */
function spoilAnIndex(path: string): void {
  const db = new DatabaseSync(path);
  const { page } = db
    .prepare(
      "SELECT rootpage AS page FROM sqlite_master WHERE type = 'index' AND tbl_name = 'named_layouts'",
    )
    .get() as { page: number };
  const { page_size: size } = db.prepare("PRAGMA page_size").get() as { page_size: number };
  db.close();
  const bytes = readFileSync(path);
  bytes.fill(0xff, (page - 1) * size, page * size);
  writeFileSync(path, bytes);
}
