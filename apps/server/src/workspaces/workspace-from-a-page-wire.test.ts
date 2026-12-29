// A Workspace started from a Page, over the wire: what it takes from the Page, and that
// a Page has at most one open, also when two windows ask at once
// (docs/adr/0002-new-workspace-from-a-source.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type Page, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
/** A Project without a repository, whose Pages start Workspaces elsewhere. */
let garden: string;
const folders: string[] = [];
const dataDir = mkdtempSync(join(tmpdir(), "loom-from-a-page-"));
const args = () => ["--agent", "fake", "--worktree-root", folders[0]!];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-from-a-page-worktrees-")), dataDir);
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
  const path = await makeRepo("pages");
  folders.push(dirname(path));
  projectId = (await loom.client.project.add({ path, name: "Pages" })).id;
  garden = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const from = ({ id }: Pick<Page, "id">) => ({
  projectId,
  source: { kind: "page" as const, pageId: id },
});
const start = (page: Pick<Page, "id">, by = loom) => by.client.workspace.create(from(page));

async function workspaceNow({ id }: Pick<Workspace, "id">): Promise<Workspace> {
  for await (const event of await loom.client.workspace.list()) {
    if (event.type === "snapshot") return event.data.find((each) => each.id === id)!;
  }
  throw new Error("The list of Workspaces ended");
}
const until = (workspace: Pick<Workspace, "id">, state: Workspace["state"]) =>
  vi.waitFor(async () => {
    const now = await workspaceNow(workspace);
    expect(now.state).toBe(state);
    return now;
  }, 15_000);

const taken = expect.objectContaining({
  code: "CONFLICT",
  data: { reason: "page-has-workspace" },
  message: expect.stringMatching(/already has an open Workspace, “.+”/),
});

test("a Workspace takes its name from its Page's title, and its branch from its name", async () => {
  const page = await writtenPage(loom, { projectId: garden }, "Tie up the beans");
  const made = await start(page);
  expect(made).toMatchObject({
    projectId,
    title: "Tie up the beans",
    source: { kind: "page", pageId: page.id },
  });
  expect((await until(made, "open")).worktree!.branch).toMatch(/(^|\/)tie-up-the-beans$/);

  const other = await writtenPage(loom, { projectId }, "What nobody should read on GitHub");
  const named = await loom.client.workspace.create({ ...from(other), name: "Faster start" });
  expect(named.title).toBe("Faster start");
  expect((await until(named, "open")).worktree!.branch).toMatch(/(^|\/)faster-start$/);

  const long = await writtenPage(loom, { projectId }, "again and ".repeat(90));
  const { title } = await start(long);
  expect(title.length).toBeLessThanOrEqual(200);
  expect(title).toMatch(/^again and .*…$/);
});

test("a Page has one open Workspace at a time, and any number one after another", async () => {
  const page = await writtenPage(loom, { projectId }, "One at a time");
  const first = await start(page);
  await expect(start(page)).rejects.toEqual(taken);
  await until(first, "open");
  await expect(start(page)).rejects.toEqual(taken);

  await loom.client.workspace.close({ workspaceId: first.id });
  const second = await start(page);
  await expect(start(page)).rejects.toEqual(taken);

  // The rule is kept with the Workspaces, so it holds after a restart.
  await until(second, "open");
  loom.close();
  await server.stop();
  server = await spawnServer(args(), { dataDir });
  loom = await connectClient(server);
  await expect(start(page)).rejects.toEqual(taken);
});

test("of several windows that start one from the same Page at once, one does", async () => {
  const windows = await Promise.all([1, 2, 3, 4].map(() => connectClient(server)));
  for (const round of [1, 2, 3]) {
    const page = await writtenPage(loom, { projectId }, `At once ${round}`);
    const outcomes = await Promise.allSettled(windows.map((each) => start(page, each)));
    const made = outcomes.filter(({ status }) => status === "fulfilled");
    const refused = outcomes.flatMap((each) => (each.status === "rejected" ? [each.reason] : []));
    expect(made).toHaveLength(1);
    expect(refused).toEqual([taken, taken, taken]);
    expect(workspaceRefusalData.parse(refused[0].data)).toEqual({ reason: "page-has-workspace" });
  }
  for (const each of windows) each.close();
});

test("a Template and a Page in one start nothing, but a Page made from it does", async () => {
  const place = { projectId, workspaceId: null, parentId: null };
  const { client } = loom;
  const template = await client.page.create({ ...place, title: "Release", template: true });
  const steps = await client.page.create({ ...place, parentId: template.id, title: "Steps" });
  await expect(start(template)).rejects.toThrow("“Release” is a Template.");
  await expect(start(steps)).rejects.toThrow("“Steps” is in a Template.");
  const page = await client.page.create({ ...place, title: "Release 2", from: template.id });
  expect(await start(page)).toMatchObject({ title: "Release 2" });
});

test("a Database, and a Page that is deleted or never was, start nothing", async () => {
  const place = { projectId, workspaceId: null, parentId: null };
  const jobs = await loom.client.page.create({ ...place, title: "Jobs", database: true });
  await expect(start(jobs)).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: expect.stringContaining("Database"),
  });
  // A row of it is a Page like any other.
  const job = await loom.client.page.create({ ...place, parentId: jobs.id, title: "Sweep" });
  expect(await start(job)).toMatchObject({ title: "Sweep" });

  const gone = await writtenPage(loom, { projectId }, "Gone");
  await loom.client.page.remove({ pageId: gone.id });
  for (const pageId of [gone.id, "00000000-0000-4000-8000-000000000000"]) {
    await expect(start({ id: pageId })).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: expect.stringContaining("deleted"),
    });
  }
});

test("the Workspace carries on while its Page is in the Trash, and once that is gone for good", async () => {
  const page = await writtenPage(loom, { projectId }, "Leaves early");
  const made = await start(page);
  const open = await until(made, "open");
  await loom.client.page.remove({ pageId: page.id });
  expect(await workspaceNow(made)).toEqual(open);
  await loom.client.trash.restore({ id: page.id });
  await expect(start(page)).rejects.toEqual(taken);

  await loom.client.page.remove({ pageId: page.id });
  await loom.client.trash.deleteForGood({ ids: [page.id] });
  expect(await workspaceNow(made)).toEqual(open);
  await loom.client.workspace.close({ workspaceId: made.id });
  expect(await workspaceNow(made)).toMatchObject({ state: "closed", source: open.source });
});

test("a Workspace whose Project is removed stays the Page's open one, and says how to go on", async () => {
  const path = await makeRepo("barn");
  folders.push(dirname(path));
  const barn = (await loom.client.project.add({ path, name: "Barn" })).id;
  const page = await writtenPage(loom, { projectId: garden }, "Paint the barn");
  const made = await loom.client.workspace.create({ ...from(page), projectId: barn });
  const open = await until(made, "open");
  await loom.client.project.remove({ id: barn });
  expect(await workspaceNow(made)).toEqual(open);
  await expect(start(page)).rejects.toMatchObject({
    data: { reason: "page-has-workspace" },
    message: expect.stringContaining("Restore the Project"),
  });
  // Deleted for good, it takes its Workspaces along, and the Page is free.
  await loom.client.trash.deleteForGood({ ids: [barn] });
  expect(await start(page)).toMatchObject({ projectId, title: "Paint the barn" });
});
