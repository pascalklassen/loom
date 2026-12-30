// The Trash over the wire: what is deleted leaves every list and comes back as
// it was, and what is deleted for good is gone with all that was kept of it.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  applyListDelta,
  insideOf,
  pagesIn,
  type ListDelta,
  type LiveEvent,
  type Page,
  type PagePlace,
  type Project,
  type Session,
  type TrashEntry,
  type Workspace,
} from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const morning = new Date(2026, 11, 1, 9);
let server: SpawnedServer;
let worktrees: string;
beforeAll(async () => {
  worktrees = mkdtempSync(join(tmpdir(), "loom-trash-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees], {
    clock: morning,
  });
});
afterAll(async () => {
  await server?.stop();
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
});

const toClose: (() => void)[] = [];
afterEach(() => {
  for (const close of toClose.splice(0)) close();
});

/** Follows a list until its socket closes. */
const follow = <T extends { id: string }>(
  list: () => Promise<AsyncIterable<LiveEvent<T[], ListDelta<T>>>>,
) => {
  const held: { items: T[] | undefined } = { items: undefined };
  void (async () => {
    for await (const event of await list()) {
      held.items =
        event.type === "snapshot" ? event.data : applyListDelta(held.items ?? [], event.data);
    }
  })().catch(() => {});
  return held;
};

/** A window on the server, with the lists it keeps live. */
async function openLoom(on = server) {
  const connected: WsClient = await connectClient(on);
  toClose.push(connected.close);
  const { client } = connected;
  const lists = {
    pages: follow<Page>(() => client.page.list()),
    projects: follow<Project>(() => client.project.list()),
    trash: follow<TrashEntry>(() => client.trash.list()),
    sessions: follow<Session>(() => client.session.list()),
    workspaces: follow<Workspace>(() => client.workspace.list()),
  };
  await vi.waitFor(() => {
    for (const { items } of Object.values(lists)) expect(items).toBeDefined();
  });
  return {
    ...connected,
    get pages() {
      return lists.pages.items!;
    },
    get projects() {
      return lists.projects.items!;
    },
    get sessions() {
      return lists.sessions.items!;
    },
    get workspaces() {
      return lists.workspaces.items!;
    },
    /** What is in the Trash: each entry by what it is called, and the Pages it holds. */
    get trash() {
      return Object.fromEntries(
        lists.trash.items!.map((entry) => [
          entry.kind === "page"
            ? entry.pages[0]!.title
            : entry.kind === "project"
              ? entry.project.name
              : entry.kind === "rows"
                ? `${entry.rows} rows`
                : entry.property.name,
          entry.pages.map(({ title }) => title),
        ]),
      );
    },
    entryOf: (id: string) => lists.trash.items!.find((entry) => entry.id === id),
    /** The titles directly in a place, in the person's order. */
    titlesIn: (place: PagePlace) => pagesIn(lists.pages.items!, place).map(({ title }) => title),
  };
}
type Loom = Awaited<ReturnType<typeof openLoom>>;

const directlyIn = (projectId: string): PagePlace => ({
  projectId,
  workspaceId: null,
  parentId: null,
});

/** Makes a Page with this title, on top of its place. */
async function titled({ client }: Loom, title: string, place: PagePlace): Promise<Page> {
  const page = await client.page.create(place);
  await client.page.update({ pageId: page.id, client: "test", title });
  return { ...page, title };
}

/** A Project with Beds, in which are Fence (with Beans in it) and Path, and with Tools below. */
async function garden(loom: Loom, name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const place = directlyIn(projectId);
  const tools = await titled(loom, "Tools", place);
  const beds = await titled(loom, "Beds", place);
  const path = await titled(loom, "Path", insideOf(beds));
  const fence = await titled(loom, "Fence", insideOf(beds));
  const beans = await titled(loom, "Beans", insideOf(fence));
  return { projectId, place, tools, beds, path, fence, beans };
}

async function textOf(loom: Loom, pageId: string): Promise<string> {
  const window = new PageWindow(loom, pageId);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  const { text } = window;
  window.sync.close();
  return text;
}

async function write(loom: Loom, pageId: string, words: string): Promise<void> {
  const window = new PageWindow(loom, pageId);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  window.type(words);
  window.sync.close();
  await vi.waitFor(async () => expect(await textOf(loom, pageId)).toContain(words));
}

async function ownRepo(name: string): Promise<string> {
  const path = await makeRepo(name);
  toClose.push(() => rmSync(dirname(path), { recursive: true, force: true }));
  return path;
}

test("a deleted Page goes to the Trash with all in it, and comes back to its old place", async () => {
  const here = await openLoom();
  const there = await openLoom();
  const { place, beds, fence, beans, path } = await garden(here, "Round trip");
  await write(here, beans.id, "Sow in April");
  await server.setClock(new Date(2026, 11, 2, 10));

  await here.client.page.remove({ pageId: beds.id });
  await vi.waitFor(() => {
    expect(there.titlesIn(place)).toEqual(["Tools"]);
    expect(there.pages.filter(({ projectId }) => projectId === beds.projectId)).toHaveLength(1);
    expect(there.trash).toMatchObject({ Beds: ["Beds", "Fence", "Beans", "Path"] });
  });
  const entry = there.entryOf(beds.id)!;
  expect(entry).toMatchObject({ kind: "page", by: { kind: "person" } });
  expect(new Date(entry.at).getDate()).toBe(2);

  expect(await here.client.trash.restore({ id: beds.id })).toMatchObject({
    page: { id: beds.id, parentId: null },
    project: null,
  });
  await vi.waitFor(() => {
    expect(there.titlesIn(place)).toEqual(["Beds", "Tools"]);
    expect(there.titlesIn(insideOf(beds))).toEqual(["Fence", "Path"]);
    expect(there.titlesIn(insideOf(fence))).toEqual(["Beans"]);
    expect(there.entryOf(beds.id)).toBeUndefined();
  });
  expect(await textOf(here, beans.id)).toBe("Sow in April");
  expect(path.parentId).toBe(beds.id);
});

test("a Page in the Trash takes no changes but the last words of a window that had it open", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { place, tools, beds, fence, beans } = await garden(loom, "Locked");
  const window = new PageWindow(loom, beans.id);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  await client.page.remove({ pageId: fence.id });

  const inTrash = { code: "CONFLICT", message: "This Page is in the Trash. Restore it first." };
  for (const pageId of [fence.id, beans.id]) {
    await expect(client.page.remove({ pageId })).rejects.toMatchObject(inTrash);
    await expect(client.page.setIcon({ pageId, icon: "🌱" })).rejects.toMatchObject(inTrash);
    await expect(client.page.move({ pageId, to: { in: place } })).rejects.toMatchObject(inTrash);
  }
  for (const attempt of [
    client.page.create(insideOf(fence)),
    client.page.move({ pageId: tools.id, to: { in: insideOf(beans) } }),
    client.page.move({ pageId: tools.id, to: { beside: fence.id, edge: "after" } }),
  ]) {
    await expect(attempt).rejects.toMatchObject({ code: "NOT_FOUND" });
  }

  window.type("Climbing ones");
  window.retitle("Runner beans");
  await vi.waitFor(() => expect(loom.trash).toMatchObject({ Fence: ["Fence", "Runner beans"] }));
  await client.trash.restore({ id: fence.id });
  expect(await textOf(loom, beans.id)).toBe("Climbing ones");
  await vi.waitFor(() => {
    expect(loom.titlesIn(insideOf(beds))).toEqual(["Fence", "Path"]);
    expect(loom.titlesIn(insideOf(fence))).toEqual(["Runner beans"]);
  });
});

test("one deleted before the Page it was in goes into the Project while that is in the Trash", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { place, beds, fence, beans } = await garden(loom, "Two steps");
  await client.page.remove({ pageId: fence.id });
  await client.page.remove({ pageId: beds.id });
  await vi.waitFor(() =>
    expect(loom.trash).toMatchObject({ Beds: ["Beds", "Path"], Fence: ["Fence", "Beans"] }),
  );

  expect((await client.trash.restore({ id: fence.id })).page).toMatchObject(place);
  await client.trash.restore({ id: beds.id });
  await vi.waitFor(() => {
    expect(loom.titlesIn(place)).toEqual(["Fence", "Beds", "Tools"]);
    expect(loom.titlesIn(insideOf(beds))).toEqual(["Path"]);
    expect(loom.titlesIn(insideOf(fence))).toEqual(["Beans"]);
  });
  expect(beans.parentId).toBe(fence.id);
});

test("a deleted Page's place moves with what it was in, also to another Project", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const from = await garden(loom, "Moves from");
  const to = await garden(loom, "Moves to");
  await client.page.remove({ pageId: from.fence.id });
  await client.page.move({ pageId: from.beds.id, to: { in: insideOf(to.tools) } });
  await vi.waitFor(() =>
    expect(loom.entryOf(from.fence.id)?.pages.map(({ projectId }) => projectId)).toEqual([
      to.projectId,
      to.projectId,
    ]),
  );
  // Its first Project may go; it isn't in that one any more.
  await client.project.remove({ id: from.projectId });
  expect(await client.trash.restore({ id: from.fence.id })).toMatchObject({
    page: { projectId: to.projectId, parentId: from.beds.id },
    project: null,
  });
  await vi.waitFor(() => expect(loom.titlesIn(insideOf(from.beds))).toEqual(["Fence", "Path"]));
});

test("a removed Project takes its Pages and chats along, and comes back for one of its Pages", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const repo = await ownRepo("shed");
  const shed = await client.project.add({ path: repo });
  const place = directlyIn(shed.id);
  const plan = await titled(loom, "Plan", place);
  const roof = await titled(loom, "Roof", insideOf(plan));
  const walls = await titled(loom, "Walls", insideOf(plan));
  const chat = await client.session.create({ projectId: shed.id, text: "hello" });
  await client.page.remove({ pageId: roof.id });

  await client.project.remove({ id: shed.id });
  await vi.waitFor(() => {
    expect(loom.projects.some(({ id }) => id === shed.id)).toBe(false);
    expect(loom.pages.some(({ projectId }) => projectId === shed.id)).toBe(false);
    expect(loom.trash).toMatchObject({ shed: ["Plan", "Walls"], Roof: ["Roof"] });
  });
  expect(existsSync(join(repo, ".git"))).toBe(true);
  await expect(client.page.create(place)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(client.project.update({ id: shed.id, name: "x" })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(client.trash.restore({ id: walls.id })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });

  // The Project first, so that Roof finds its place in it.
  expect(await client.trash.restore({ id: roof.id })).toMatchObject({
    page: { id: roof.id, parentId: plan.id },
    project: shed,
  });
  await vi.waitFor(() => {
    expect(loom.projects.find(({ id }) => id === shed.id)).toEqual(shed);
    expect(loom.titlesIn(place)).toEqual(["Plan"]);
    expect(loom.titlesIn(insideOf(plan))).toEqual(["Walls", "Roof"]);
    expect(loom.sessions.some(({ id }) => id === chat.id)).toBe(true);
    expect(loom.entryOf(shed.id)).toBeUndefined();
    expect(loom.entryOf(roof.id)).toBeUndefined();
  });
});

test("deleted for good, a Page is gone with all inside it, and one deleted before it loses its place", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { place, tools, beds, fence, beans, path } = await garden(loom, "For good");
  await write(loom, path.id, "Gravel");
  await client.page.remove({ pageId: fence.id });
  await client.page.remove({ pageId: beds.id });

  // What isn't in the Trash is left alone.
  expect(await client.trash.deleteForGood({ ids: [beds.id, tools.id] })).toEqual({
    ids: [beds.id],
  });
  await vi.waitFor(() => {
    expect(loom.entryOf(beds.id)).toBeUndefined();
    expect(loom.entryOf(fence.id)?.pages[0]).toMatchObject(place);
  });
  for (const pageId of [beds.id, path.id]) {
    await expect(client.page.changesSince({ pageId, version: 0 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  }
  await expect(client.trash.restore({ id: beds.id })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await client.trash.restore({ id: fence.id });
  await vi.waitFor(() => {
    expect(loom.titlesIn(place)).toEqual(["Fence", "Tools"]);
    expect(loom.titlesIn(insideOf(fence))).toEqual(["Beans"]);
  });
  expect(beans.parentId).toBe(fence.id);
});

test("a Project deleted for good takes Pages, chats and Workspaces along, and leaves its folders", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const repo = await ownRepo("barn");
  const barn = await client.project.add({ path: repo });
  // Its agent is at work until it is stopped.
  const workspace = await client.workspace.create({ projectId: barn.id, text: "hang on" });
  // Its Worktree takes git more than a second on a busy Windows.
  const madeIn = { timeout: 15_000 };
  await vi.waitFor(
    () => expect(loom.workspaces.find(({ id }) => id === workspace.id)?.state).toBe("open"),
    madeIn,
  );
  await vi.waitFor(
    () =>
      expect(loom.sessions.find(({ workspaceId }) => workspaceId === workspace.id)?.state).toBe(
        "working",
      ),
    madeIn,
  );
  const { worktree } = loom.workspaces.find(({ id }) => id === workspace.id)!;
  await client.session.create({ projectId: barn.id, text: "hello" });
  const plan = await titled(loom, "Plan", directlyIn(barn.id));
  const notes = await titled(loom, "Notes", {
    projectId: barn.id,
    workspaceId: workspace.id,
    parentId: null,
  });
  await client.page.remove({ pageId: plan.id });
  await client.project.remove({ id: barn.id });

  const { ids } = await client.trash.deleteForGood({ ids: [barn.id] });
  expect(new Set(ids)).toEqual(new Set([barn.id, plan.id]));
  await vi.waitFor(() => {
    expect(loom.sessions.some(({ projectId }) => projectId === barn.id)).toBe(false);
    expect(loom.workspaces.some(({ projectId }) => projectId === barn.id)).toBe(false);
    expect(loom.entryOf(plan.id)).toBeUndefined();
  });
  for (const pageId of [plan.id, notes.id]) {
    await expect(client.page.changesSince({ pageId, version: 0 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  }
  expect(existsSync(join(repo, ".git"))).toBe(true);
  expect(existsSync(worktree!.path)).toBe(true);
  // Its repository is free again.
  expect(await client.project.add({ path: repo })).toMatchObject({ name: "barn" });
}, 30_000);

test("nothing leaves the Trash on its own, over a year and a restart, until it is emptied", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-trash-"));
  toClose.push(() => rmSync(dataDir, { recursive: true, force: true }));
  let own = await spawnServer(["--agent", "fake"], { dataDir, clock: morning });
  let loom = await openLoom(own);
  const kept = await garden(loom, "Kept");
  const gone = await garden(loom, "Gone");
  await loom.client.page.remove({ pageId: kept.beds.id });
  await loom.client.project.remove({ id: gone.projectId });
  await own.setClock(new Date(2027, 11, 24));
  loom.close();
  await own.stop();

  own = await spawnServer(["--agent", "fake"], { dataDir, clock: new Date(2027, 11, 25) });
  loom = await openLoom(own);
  expect(loom.trash).toEqual({
    Beds: ["Beds", "Fence", "Beans", "Path"],
    Gone: ["Beds", "Fence", "Beans", "Path", "Tools"],
  });
  expect(loom.pages.map(({ title }) => title)).toEqual(["Tools"]);
  // The single changes of a year ago are gone; one from today is kept beside the Versions.
  await loom.client.page.update({ pageId: kept.beds.id, client: "test", title: "Old beds" });
  await loom.client.trash.deleteForGood({ ids: [gone.projectId, kept.beds.id] });
  await vi.waitFor(() => expect(loom.trash).toEqual({}));
  loom.close();
  await own.stop();

  // Nothing of them is left in the database.
  const db = new DatabaseSync(join(dataDir, "loom.db"), { readOnly: true });
  const pages = db.prepare("SELECT title FROM pages").all();
  const history = db
    .prepare("SELECT page_id AS id FROM page_changes UNION SELECT page_id FROM page_versions")
    .all();
  db.close();
  expect(pages).toEqual([{ title: "Tools" }]);
  expect(history).toEqual([{ id: kept.tools.id }]);
});
