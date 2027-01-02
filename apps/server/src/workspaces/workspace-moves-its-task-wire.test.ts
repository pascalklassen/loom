// The status of the Task a Workspace is started from, over the wire: Loom moves it as the
// Workspace starts, lands, closes and fails, in the same step, so that a stop in the middle
// leaves both or neither (docs/adr/0002-new-workspace-from-a-source.md).

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import {
  callerAllowed,
  contract,
  loomToolInputs,
  workspaceStateFacts,
  type Option,
  type Page,
  type Property,
  type StatusPart,
  type Workspace,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { runGit } from "../git/git-runner.ts";
import { did } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let shop: string;
let repo: string;
const folders: string[] = [];
const dataDir = mkdtempSync(join(tmpdir(), "loom-moves-a-task-"));
const args = () => ["--agent", "fake", "--worktree-root", folders[0]!];
const git = (...given: string[]) => runGit(given, { cwd: repo, kind: "write" });
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-moves-a-task-worktrees-")), dataDir);
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
  repo = await makeRepo("shop");
  folders.push(dirname(repo));
  // The squash commit takes the repository's identity.
  await git("config", "user.name", "Person");
  await git("config", "user.email", "person@example.invalid");
  writeFileSync(join(repo, "till.txt"), "It rings\n");
  await git("add", "till.txt");
  await git("commit", "-m", "A till");
  shop = (await loom.client.project.add({ path: repo, name: "Shop" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

async function anotherRepo(): Promise<string> {
  const path = await makeRepo("another");
  folders.push(dirname(path));
  await runGit(["config", "user.name", "Person"], { cwd: path, kind: "write" });
  await runGit(["config", "user.email", "person@example.invalid"], { cwd: path, kind: "write" });
  return path;
}

/** Kills Loom, and starts it again; `meanwhile` is done in between. */
async function restart(meanwhile = () => {}): Promise<void> {
  const exited = new Promise((resolve) => server.child.once("exit", resolve));
  server.child.kill("SIGKILL");
  await exited;
  loom.close();
  await server.stop();
  meanwhile();
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
}

const place = (parentId: string | null = null) => ({
  projectId: shop,
  workspaceId: null,
  parentId,
});

/** A Database whose Status has two statuses in each part, and one Task in it. */
async function taskIn(status: string) {
  const { client } = loom;
  const database = await client.page.create({ ...place(), title: "Jobs", database: true });
  const { property } = await client.database.addProperty({
    databaseId: database.id,
    name: "State",
    type: "status",
  });
  const of = { databaseId: database.id, propertyId: property.id };
  for (const [name, part] of [
    ["Next", "todo"],
    ["In review", "doing"],
    ["Dropped", "done"],
  ] satisfies [string, StatusPart][]) {
    await client.database.addOption({ ...of, name, part });
  }
  const task = await client.page.create({ ...place(database.id), title: "Fix the till" });
  const jobs = {
    database,
    of,
    task,
    optionIn: async (name: string): Promise<Option> => {
      const { options } = await stateOf(database);
      return options!.find((each) => each.name === name && !each.deleted)!;
    },
    /** The person gives the Task another status. */
    give: async (name: string) => {
      const value = (await jobs.optionIn(name)).id;
      return client.database.setValues({
        rows: [{ page: task.id, values: { [property.id]: value } }],
      });
    },
    now: () => statusOf(database, task),
  };
  if (status !== "To do") await jobs.give(status);
  return jobs;
}

type Jobs = Awaited<ReturnType<typeof taskIn>>;

async function known({ id: databaseId }: Page) {
  for await (const event of await loom.client.database.subscribe({ databaseId })) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The Database's stream ended");
}
const stateOf = async (database: Page): Promise<Property> =>
  (await known(database)).setup.properties.find(({ type }) => type === "status")!;
/** What the Task's status is called. */
async function statusOf(database: Page, task: Page): Promise<string | undefined> {
  const { setup, rows } = await known(database);
  const property = setup.properties.find(({ type }) => type === "status");
  const held = rows.find(({ page }) => page === task.id)?.values[property?.id ?? ""];
  return property?.options!.find(({ id }) => id === held)?.name;
}

/** What Loom did to a Page, the oldest first, and for which Workspace. */
const didBy = async ({ id: pageId }: Page) =>
  (await loom.client.page.versions({ pageId }))
    .toReversed()
    .flatMap(({ by, reason }) =>
      by.kind === "loom" && reason?.type === "did" ? [[reason.what, reason.workspaceId]] : [],
    );

async function workspaceNow({ id }: Pick<Workspace, "id">): Promise<Workspace> {
  for await (const event of await loom.client.workspace.list()) {
    if (event.type === "snapshot") return event.data.find((each) => each.id === id)!;
  }
  throw new Error("The list of Workspaces ended");
}
/** All that a chat's agent said. */
async function saidIn({ id }: AgentChat): Promise<string> {
  for await (const event of await loom.client.session.subscribe({ sessionId: id })) {
    if (event.type !== "snapshot") continue;
    return event.data.entries
      .flatMap((entry) => (entry.event.type === "text" ? [entry.event.text] : []))
      .join("");
  }
  throw new Error("The chat's stream ended");
}
async function saysItChanged({ id }: AgentChat): Promise<boolean> {
  for await (const event of await loom.client.session.list()) {
    if (event.type === "snapshot") {
      return event.data.find((each) => each.id === id)?.sourceChanged ?? false;
    }
  }
  throw new Error("The list of chats ended");
}
const until = (workspace: Pick<Workspace, "id">, state: Workspace["state"]) =>
  vi.waitFor(async () => {
    const now = await workspaceNow(workspace);
    expect(now.state).toBe(state);
    return now;
  }, 15_000);

const start = (page: Page, text?: string) =>
  loom.client.workspace.create({
    projectId: shop,
    source: { kind: "page", pageId: page.id },
    ...(text ? { text, permissionMode: "full-access" } : {}),
  });
/** Resolves once the list tells of the Workspace like this. */
async function seen({ id }: Workspace, like: (now: Workspace) => boolean): Promise<void> {
  for await (const event of await loom.client.workspace.list()) {
    const all = event.type === "snapshot" ? event.data : [];
    if (event.type === "delta" && event.data.type === "upsert") all.push(event.data.item);
    if (all.some((each) => each.id === id && like(each))) return;
  }
}
/** The Workspace once Loom is done with it for now. */
const settledNow = (workspace: Workspace) =>
  vi.waitFor(async () => {
    const now = await workspaceNow(workspace);
    expect(workspaceStateFacts[now.state].busy).toBe(false);
    return now;
  }, 15_000);

/** A git hook of the repository that says it runs, then does this, or waits until it is removed. */
function hook(name: string, script: string) {
  const path = join(repo, ".git", "hooks", name);
  const ran = `${path}.ran`;
  mkdirSync(dirname(path), { recursive: true });
  const waits = `while [ -e "${ran}" ]; do sleep 0.1; done`;
  writeFileSync(path, `#!/bin/sh\ntouch "${ran}"\n${script === "waits" ? waits : script}\n`);
  chmodSync(path, 0o755);
  return {
    path,
    runs: () => existsSync(ran),
    remove: () => [path, ran].forEach((each) => rmSync(each, { force: true })),
  };
}

let files = 0;
/** One started from the Page, open, whose agent has written a file. */
async function atWork(page: Page): Promise<Workspace> {
  files += 1;
  const { id } = await start(page, `write file-${files}.txt words`);
  await AgentChat.inWorkspace(loom, id);
  return until({ id }, "open");
}
const land = ({ id: workspaceId }: Workspace) =>
  loom.client.workspace.land({
    workspaceId,
    route: "local",
    checkOverride: "The Project has no check.",
  });
const close = ({ id: workspaceId }: Workspace) =>
  loom.client.workspace.close({ workspaceId, discard: true });

test("starting moves a Task to the first status under In progress, landing to the first under Done, and its history says so", async () => {
  const { task, now } = await taskIn("Next");
  const workspace = await atWork(task);
  expect(await now()).toBe("In progress");
  expect(await land(workspace)).toMatchObject({ state: "closed" });
  expect(await now()).toBe("Done");
  expect(await didBy(task)).toEqual([
    ["Moved to In progress", workspace.id],
    ["Moved to Done", workspace.id],
  ]);
});

test("a Task that gets a day with its status moves those along that wait for it", async () => {
  const { database, of, task, optionIn } = await taskIn("Next");
  const { client } = loom;
  const { databaseId } = of;
  const add = async (name: string, more: { type: "date" } | { type: "pages"; linksTo: string }) =>
    (await client.database.addProperty({ databaseId, name, ...more })).property.id;
  const on = await add("On", { type: "date" });
  const by = await add("Waits for", { type: "pages", linksTo: databaseId });
  await client.database.setWaits({ databaseId, waits: { by, moves: { from: on, until: null } } });
  const becomes = (await optionIn("In progress")).id;
  const rules = [{ becomes, sets: [{ property: on, to: "2026-12-20" }] }];
  await client.database.changeProperty({ ...of, rules });
  const values = { [on]: "2026-12-16", [by]: [task.id] };
  const next = await client.page.create({ ...place(databaseId), title: "Open the till", values });
  const workspace = await atWork(task);
  const { rows } = await known(database);
  expect(rows.find(({ page }) => page === next.id)?.values[on]).toBe("2026-12-21");
  expect(await didBy(next)).toEqual([["Moved along with a row it waits for", workspace.id]]);
});

test("closing without landing puts the status from before back, also after a restart", async () => {
  const { task, now } = await taskIn("Next");
  const workspace = await atWork(task);
  expect(workspace.putsTaskBack).toBe(true);
  await restart();
  await close(workspace);
  expect(await now()).toBe("Next");
  expect(await didBy(task)).toEqual([
    ["Moved to In progress", workspace.id],
    ["Moved back to Next", workspace.id],
  ]);
  // The next one starts from there again, and a Task that was done is done again.
  const next = await atWork(task);
  expect(await now()).toBe("In progress");
  await close(next);
  expect(await now()).toBe("Next");

  const done = await taskIn("Dropped");
  const again = await atWork(done.task);
  expect(await done.now()).toBe("In progress");
  await close(again);
  expect(await done.now()).toBe("Dropped");
});

test("one that can't be made puts it back at once, and trying again moves it again", async () => {
  const { task, now } = await taskIn("To do");
  const failing = hook("post-checkout", "exit 1");
  const failed = await until(await start(task), "failed");
  expect(await now()).toBe("To do");
  expect(await didBy(task)).toEqual([
    ["Moved to In progress", failed.id],
    ["Moved back to To do", failed.id],
  ]);
  failing.remove();
  await until(await start(task), "open");
  expect(await now()).toBe("In progress");
});

test("a failed setup changes nothing, nor does trying it again; closing then puts it back", async () => {
  await loom.client.project.update({ id: shop, setupCommand: "exit 4" });
  const { task, now } = await taskIn("To do");
  const workspace = await until(await start(task), "setup-failed");
  await loom.client.workspace.retrySetup({ workspaceId: workspace.id });
  await until(workspace, "setup-failed");
  expect(await now()).toBe("In progress");
  await loom.client.workspace.startAnyway({ workspaceId: workspace.id });
  await until(workspace, "open");
  await loom.client.project.update({ id: shop, setupCommand: null });
  expect(await didBy(task)).toEqual([["Moved to In progress", workspace.id]]);
  await close(workspace);
  expect(await now()).toBe("To do");
});

test("a landing or a close that is refused changes nothing", async () => {
  const { task, now } = await taskIn("To do");
  const workspace = await atWork(task);
  await expect(
    loom.client.workspace.land({ workspaceId: workspace.id, route: "local" }),
  ).rejects.toMatchObject({ data: { reason: "check-not-green" } });
  await expect(loom.client.workspace.close({ workspaceId: workspace.id })).rejects.toMatchObject({
    data: { reason: "uncommitted-changes" },
  });
  expect(await didBy(task)).toEqual([["Moved to In progress", workspace.id]]);
  expect(await now()).toBe("In progress");
});

test("a Task already in the right part stays as it is, and has nothing to put back", async () => {
  const working = await taskIn("In review");
  const first = await atWork(working.task);
  expect(first).not.toHaveProperty("putsTaskBack");
  expect(await working.now()).toBe("In review");
  await close(first);
  expect(await working.now()).toBe("In review");
  expect(await didBy(working.task)).toEqual([]);

  // Moved to Done by the person before it landed.
  const { task, now, give } = await taskIn("To do");
  const second = await atWork(task);
  await give("Dropped");
  await land(second);
  expect(await now()).toBe("Dropped");
  expect(await didBy(task)).toEqual([["Moved to In progress", second.id]]);
});

test("a status that was changed meanwhile is never put back, not even once it is changed back", async () => {
  const moved = await taskIn("To do");
  const first = await atWork(moved.task);
  await moved.give("In review");
  await close(first);
  expect(await moved.now()).toBe("In review");

  const back = await taskIn("To do");
  const second = await atWork(back.task);
  await back.give("In review");
  await back.give("In progress");
  await close(second);
  expect(await back.now()).toBe("In progress");
  expect(await didBy(back.task)).toEqual([["Moved to In progress", second.id]]);

  // A landing goes by where it is, whoever moved it there.
  const landed = await taskIn("To do");
  const third = await atWork(landed.task);
  await landed.give("Next");
  await land(third);
  expect(await landed.now()).toBe("Done");
});

test("the first status is the first in the person's order that is there", async () => {
  const { of, task, now, optionIn } = await taskIn("To do");
  const id = async (name: string) => (await optionIn(name)).id;
  await loom.client.database.changeOption({
    ...of,
    optionId: await id("In review"),
    before: await id("In progress"),
  });
  await loom.client.database.removeOption({ ...of, optionId: await id("Done") });
  const workspace = await atWork(task);
  expect(await now()).toBe("In review");
  await land(workspace);
  expect(await now()).toBe("Dropped");
});

test("in place of an earlier status that was deleted meanwhile it gets the first one left of that part", async () => {
  const { of, task, now, optionIn } = await taskIn("Next");
  const workspace = await atWork(task);
  await loom.client.database.removeOption({ ...of, optionId: (await optionIn("Next")).id });
  await close(workspace);
  expect(await now()).toBe("To do");
});

test("when the status Loom set was deleted, the one the Task got instead stays", async () => {
  const { of, task, now, optionIn } = await taskIn("To do");
  const workspace = await atWork(task);
  await loom.client.database.removeOption({ ...of, optionId: (await optionIn("In progress")).id });
  await close(workspace);
  expect(await now()).toBe("In review");
});

test("a Page that is no Task stays as it is and stops nothing", async () => {
  const asPage = await writtenPage(loom, { projectId: shop }, "Only a Page");
  await land(await atWork(asPage));
  expect(await didBy(asPage)).toEqual([]);
});

const remove = ({ id: pageId }: Page) => loom.client.page.remove({ pageId });
const restore = ({ id }: Page) => loom.client.trash.restore({ id });

/** What can happen to a Task meanwhile, and what makes its Page readable again. */
const goings: [string, (jobs: Jobs) => Promise<unknown>, again?: (jobs: Jobs) => unknown][] = [
  [
    "moved out of its Database",
    ({ task }) => loom.client.page.move({ pageId: task.id, to: { in: place() } }),
  ],
  [
    "moved to a Database without a Status",
    async ({ task }) => {
      const { client } = loom;
      const other = await client.page.create({ ...place(), title: "Books", database: true });
      await client.page.move({ pageId: task.id, to: { in: place(other.id) } });
    },
  ],
  ["in the Trash", ({ task }) => remove(task), ({ task }) => restore(task)],
  [
    "in the Trash with its Database",
    ({ database }) => remove(database),
    ({ database }) => restore(database),
  ],
  ["without its Status Property", ({ of }) => loom.client.database.removeProperty(of)],
  [
    "with a choice in place of its Status",
    ({ of }) => loom.client.database.changeType({ ...of, type: "choice" }),
  ],
];

test.each(goings)("a Task that is %s stays as it is and stops nothing", async (_, goes, again) => {
  for (const end of [close, land]) {
    const jobs = await taskIn("To do");
    const workspace = await atWork(jobs.task);
    await goes(jobs);
    expect(await end(workspace)).toMatchObject({ state: "closed", lastError: null });
    await again?.(jobs);
    expect(await didBy(jobs.task)).toEqual([["Moved to In progress", workspace.id]]);
  }
});

test("a Task that is deleted for good stops nothing", async () => {
  for (const end of [close, land]) {
    const { task } = await taskIn("To do");
    const workspace = await atWork(task);
    await remove(task);
    await loom.client.trash.deleteForGood({ ids: [task.id] });
    expect(await end(workspace)).toMatchObject({ state: "closed", lastError: null });
  }
});

test("a chat that is gone for good with its Project stops no start and no landing of the Page it was about", async () => {
  const { client } = loom;
  const { task, now } = await taskIn("Next");
  const other = (await client.project.add({ path: await anotherRepo(), name: "Barn" })).id;
  const { id } = await client.workspace.create({
    projectId: other,
    source: { kind: "page", pageId: task.id },
    text: "hello",
  });
  const chat = await AgentChat.inWorkspace(loom, id);
  await until({ id }, "open");
  await did(chat, "read", { page: task.id });
  await client.project.remove({ id: other });
  await client.trash.deleteForGood({ ids: [other] });
  // Its Workspace is gone, and so ended without landing.
  expect(await now()).toBe("Next");
  expect((await didBy(task)).slice(-1)).toEqual([["Moved back to Next", id]]);

  const next = await atWork(task);
  expect(await now()).toBe("In progress");
  expect(await land(next)).toMatchObject({ state: "closed", lastError: null });
  expect(await now()).toBe("Done");
});

test("a Project deleted for good puts back only what nobody changed since", async () => {
  const { client } = loom;
  const [changed, landed] = [await taskIn("Next"), await taskIn("Next")];
  const other = (await client.project.add({ path: await anotherRepo(), name: "Mill" })).id;
  const from = async ({ task }: Jobs) => {
    const { id } = await client.workspace.create({
      projectId: other,
      source: { kind: "page", pageId: task.id },
      text: "write words.txt words",
      permissionMode: "full-access",
    });
    await AgentChat.inWorkspace(loom, id);
    return until({ id }, "open");
  };
  await from(changed);
  await changed.give("In review");
  await land(await from(landed));
  await client.project.remove({ id: other });
  await client.trash.deleteForGood({ ids: [other] });
  expect(await changed.now()).toBe("In review");
  expect(await landed.now()).toBe("Done");
});

test("moved to another Database with a Status, a Task that lands is done there, and one that closes stays", async () => {
  const [landed, closed, home] = [
    await taskIn("To do"),
    await taskIn("To do"),
    await taskIn("Next"),
  ];
  for (const [{ task }, end, status] of [
    [landed, land, "Done"],
    [closed, close, "In progress"],
  ] as const) {
    const workspace = await atWork(task);
    await loom.client.page.move({ pageId: task.id, to: { in: place(home.database.id) } });
    await end(workspace);
    expect(await statusOf(home.database, task)).toBe(status);
  }
});

test("a stop while it is being made leaves neither: it failed, and the Task is back", async () => {
  const { task, now } = await taskIn("Next");
  const slow = hook("post-checkout", "waits");
  const workspace = await start(task);
  await vi.waitFor(() => expect(slow.runs()).toBe(true), 10_000);
  expect(await now()).toBe("In progress");
  await restart();
  slow.remove();
  await until(workspace, "failed");
  expect(await now()).toBe("Next");
});

test("a stop before a landing is noted leaves the Task in progress, and after it done", async () => {
  const { task, now } = await taskIn("Next");
  const workspace = await atWork(task);
  // Git has merged, and Loom doesn't know it yet.
  const slow = hook("post-merge", "waits");
  void land(workspace).catch(() => {});
  await vi.waitFor(() => expect(slow.runs()).toBe(true), 10_000);
  await restart();
  slow.remove();
  expect(await until(workspace, "open")).toMatchObject({ landing: null });
  expect(await now()).toBe("In progress");
  await close(workspace);
  expect(await now()).toBe("Next");

  const second = await atWork(task);
  const noted = seen(second, ({ landing }) => landing !== null);
  void land(second).catch(() => {});
  await noted;
  await restart();
  const { state, landing } = await settledNow(second);
  expect(landing).not.toBeNull();
  if (state === "close-failed") await close(second);
  expect(await now()).toBe("Done");
  expect((await didBy(task)).slice(-1)).toEqual([["Moved to Done", second.id]]);
});

test("a close that a stop cut off moves nothing until it is tried again", async () => {
  const { task, now } = await taskIn("Next");
  const workspace = await atWork(task);
  await restart(() => {
    // As it is kept from when closing begins until its Worktree goes.
    const db = new DatabaseSync(join(dataDir, "loom.db"));
    db.prepare("UPDATE workspaces SET state = 'closing' WHERE id = ?").run(workspace.id);
    db.close();
  });
  await until(workspace, "close-failed");
  expect(await now()).toBe("In progress");
  await close(workspace);
  expect(await now()).toBe("Next");
});

test("a status Loom moved is no news to the Workspace's chat, and what the person changes is", async () => {
  const { task, now, give } = await taskIn("To do");
  const workspace = await atWork(task);
  const chat = await AgentChat.inWorkspace(loom, workspace.id);
  await did(chat, "read", { page: task.id });
  // Landed, and its Worktree can't be removed: the chat is still there.
  const breaking = hook("post-merge", `echo "[" >> "${join(repo, ".git", "config")}"`);
  const config = readFileSync(join(repo, ".git", "config"));
  expect(await land(workspace)).toMatchObject({ state: "close-failed" });
  breaking.remove();
  writeFileSync(join(repo, ".git", "config"), config);
  expect(await now()).toBe("Done");
  await sleep(1000);
  expect(await saysItChanged(chat)).toBe(false);
  await give("Dropped");
  await vi.waitFor(async () => expect(await saysItChanged(chat)).toBe(true), 5000);

  // It landed, so closing it at last puts nothing back.
  await close(workspace);
  expect(await now()).toBe("Dropped");
});

test("only the person starts a Workspace, and its agent is told to leave the Task's status alone", async () => {
  const { create } = contract.workspace;
  expect(callerAllowed(create["~orpc"].meta, "person")).toBe(true);
  expect(callerAllowed(create["~orpc"].meta, "agent")).toBe(false);
  expect(Object.keys(loomToolInputs).toSorted()).toEqual([
    "change_database",
    "create",
    "delete",
    "edit",
    "find",
    "find_photos",
    "import_csv",
    "move",
    "read",
    "restore",
    "take_over",
    "try_out",
  ]);

  const { task } = await taskIn("To do");
  const { id } = await start(task, "hello");
  const chat = await AgentChat.inWorkspace(loom, id);
  // The fake agent repeats what it hears.
  expect(await saidIn(chat)).toContain(
    "Leave its text alone, and its status if it is a Task, unless the person asks you to change them",
  );
});
