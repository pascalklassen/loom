// Search over the wire: what is written is found at once, by its name and by what
// it says, and what was there before Loom had an index is found too.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SearchInput, SearchResult } from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
/** What to delete at the end. */
const repos: string[] = [];
let worktrees: string;
let loom: WsClient;
beforeAll(async () => {
  repo = await makeRepo("searched");
  worktrees = mkdtempSync(join(tmpdir(), "loom-search-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const path of [repo, ...repos]) {
    if (path) rmSync(dirname(path), { recursive: true, force: true });
  }
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
});

const toClose: (() => void)[] = [];
afterEach(() => {
  for (const close of toClose.splice(0)) close();
});

const find = (text: string, more: Partial<SearchInput> = {}, { client } = loom) =>
  client.search.find({ text, projectId: null, recent: [], ...more });

/** What was found, by what it is called in the test. */
const named = (results: readonly SearchResult[], names: Record<string, string>) =>
  results.map(({ id }) => Object.entries(names).find(([, each]) => each === id)?.[0] ?? id);

/** A Page with a title and lines, as a window writes it. */
async function writePage(
  projectId: string,
  title: string,
  lines: readonly string[] = [],
  { workspaceId = null, on = loom }: { workspaceId?: string | null; on?: WsClient } = {},
) {
  const page = await on.client.page.create({ projectId, workspaceId, parentId: null });
  const window = new PageWindow(on, page.id);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  if (title) window.retitle(title);
  for (const [index, line] of lines.entries()) {
    if (index > 0) window.newLine();
    window.type(line);
  }
  return { ...page, window };
}

test("a Page is found by its name and by what it says, as soon as that is kept", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Umzug" });
  const handover = await writePage(projectId, "Wohnungsübergabe");
  const diary = await writePage(projectId, "Montag", [
    "Kisten gepackt.",
    "Schlüsselübergabe um 9 Uhr, danach zur Straße am Park",
  ]);
  const names = { handover: handover.id, diary: diary.id };

  await vi.waitFor(async () => {
    const { results, more } = await find("ubergabe");
    expect(named(results, names)).toEqual(["handover", "diary"]);
    expect(more).toBe(false);
    expect(results).toMatchObject([
      { kind: "page", by: "name", passage: null, closed: false },
      { by: "text", passage: "Schlüsselübergabe um 9 Uhr, danach zur Straße am Park" },
    ]);
  });
  expect(named((await find("strasse")).results, names)).toEqual(["diary"]);
  expect(named((await find("park umzug 9")).results, names)).toEqual(["diary"]);
  expect(named((await find("wohnungsubregabe")).results, names)).toEqual(["handover"]);

  // What it no longer says isn't found.
  diary.window.erase("Schlüsselübergabe");
  await vi.waitFor(async () =>
    expect(named((await find("ubergabe")).results, names)).toEqual(["handover"]),
  );
  expect(named((await find("kisten")).results, names)).toEqual(["diary"]);
});

test("words in quotes are found where they stand together", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Workshop" });
  const near = await writePage(projectId, "Lathe", ["Order the spare belt for the lathe"]);
  const far = await writePage(projectId, "Saw", ["The belt is worn, so order a spare"]);
  const names = { near: near.id, far: far.id };
  await vi.waitFor(async () =>
    expect(named((await find("spare belt")).results, names).toSorted()).toEqual(["far", "near"]),
  );
  const { results } = await find("„Spare Belt“ order");
  expect(named(results, names)).toEqual(["near"]);
  expect(results[0]!.passage).toBe("Order the spare belt for the lathe");
});

test("it can be narrowed to a Project, a kind and what was changed lately, also without words", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Orchard" });
  const { id: other } = await loom.client.project.add({ name: "Meadow" });
  const trees = await writePage(projectId, "Medlar trees");
  const hay = await writePage(other, "Medlar hay");
  const asked = await chat(projectId, "How old does a medlar get?");
  const names = { trees: trees.id, hay: hay.id, asked, orchard: projectId };
  await vi.waitFor(async () => expect((await find("medlar")).results).toHaveLength(3));

  const left = async (text: string, only: SearchInput["only"]) =>
    named((await find(text, { only })).results, names);
  expect(await left("medlar", { projectId, kind: "page" })).toEqual(["trees"]);
  expect(await left("medlar", { kind: "chat" })).toEqual(["asked"]);
  expect((await left("", { projectId })).toSorted()).toEqual(["asked", "orchard", "trees"]);
  expect(await left("medlar", { changedSince: Date.now() + 60_000 })).toEqual([]);
  expect(await left("", {})).toEqual([]);
});

/** Sends a chat's first message and waits for the fake agent's answer. */
async function chat(projectId: string, text: string, { client } = loom) {
  const { id } = await client.session.create({ projectId, text });
  await vi.waitFor(async () => {
    const list = await client.session.list();
    for await (const event of list) {
      if (event.type !== "snapshot") continue;
      expect(event.data.find((session) => session.id === id)?.state).toBe("idle");
      break;
    }
  }, 10_000);
  return id;
}

test("a chat is found by what the person and Claude said, not by what a command printed", async () => {
  const project = await loom.client.project.add({ path: repo, name: "Boat" });
  const said = await chat(project.id, "Look at the **rudder**\nand the anchor chain");
  const note = await writePage(project.id, "Harbour", ["The anchor holds"]);
  const names = { said, note: note.id };

  // Claude's words, by the fake agent: "You said: Look at …".
  const { results } = await vi.waitFor(async () => {
    const found = await find("you said rudder");
    expect(named(found.results, names)).toEqual(["said"]);
    return found;
  });
  expect(results[0]).toMatchObject({ kind: "chat", by: "text", closed: false });
  // Without its Markdown signs.
  expect(results[0]!.passage).toBe("You said: Look at the rudder");
  // One result, however often it matches, and Pages' text before chats'.
  await vi.waitFor(async () =>
    expect(named((await find("anchor")).results, names)).toEqual(["note", "said"]),
  );
  // Its title is its first line.
  expect((await find("rudder")).results).toMatchObject([{ id: said, by: "name" }]);

  const edited = await loom.client.session.create({
    projectId: project.id,
    text: "write rigging.txt halyard",
    permissionMode: "full-access",
  });
  await vi.waitFor(async () =>
    expect(named((await find("wrote rigging")).results, names)).toEqual([edited.id]),
  );
  expect((await find("created successfully")).results).toEqual([]);
});

test("a text that was cut off is found as far as it got", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Counting" });
  await loom.client.project.addRepository({ id: projectId, path: await repoOfItsOwn() });
  const { id } = await loom.client.session.create({ projectId, text: "hang on" });
  await vi.waitFor(async () => {
    for await (const event of await loom.client.session.subscribe({ sessionId: id })) {
      if (event.type !== "snapshot") continue;
      expect(JSON.stringify(event.data.entries)).toContain("1 2 3 ");
      break;
    }
  });
  await loom.client.session.stop({ sessionId: id });
  await vi.waitFor(async () => {
    const { results } = await find("1 2 counting hang");
    expect(results).toMatchObject([{ id, by: "text", passage: expect.stringMatching(/^1 2 3 /) }]);
  });
});

test("a Workspace and its chat are one result; once closed, it and its Pages come last and say so", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Closing" });
  await loom.client.project.addRepository({ id: projectId, path: await repoOfItsOwn() });
  const { client } = loom;
  const over = await client.workspace.create({ projectId, name: "Sail plan", text: "mizzen here" });
  const page = await writePage(projectId, "Sail sizes", [], { workspaceId: over.id });
  const open = await writePage(projectId, "Old sail");
  const names = { over: over.id, page: page.id, open: open.id };
  await vi.waitFor(async () =>
    expect(named((await find("mizzen")).results, names)).toEqual(["over"]),
  );
  expect((await find("mizzen")).results).toMatchObject([{ kind: "workspace", by: "text" }]);
  await vi.waitFor(async () => expect((await find("sail closing")).results).toHaveLength(3));

  await vi.waitFor(() => client.workspace.close({ workspaceId: over.id }), 10_000);
  await vi.waitFor(async () => {
    const { results } = await find("sail", { recent: [`page:${page.id}`] });
    expect(named(results, names)).toEqual(["open", "page", "over"]);
    expect(results.map(({ closed }) => closed)).toEqual([false, true, true]);
  }, 10_000);
});

test("twenty results come at first, and the next when asked for", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Many" });
  const made = [];
  for (let index = 0; index < 23; index += 1) {
    const page = await loom.client.page.create({ projectId, workspaceId: null, parentId: null });
    await loom.client.page.update({ pageId: page.id, client: "test", title: `Lantern ${index}` });
    made.push(page.id);
  }
  const first = await find("lantern");
  expect(first.results).toHaveLength(20);
  expect(first.more).toBe(true);
  const rest = await find("lantern", { after: 20 });
  expect(rest.results).toHaveLength(3);
  expect(rest.more).toBe(false);
  const all = [...first.results, ...rest.results].map(({ id }) => id);
  expect(all.toSorted()).toEqual(made.toSorted());
  // The one opened last comes first.
  const recent = [`page:${made[3]}`, `page:${made[7]}`];
  expect((await find("lantern", { recent })).results.slice(0, 2).map(({ id }) => id)).toEqual([
    made[3],
    made[7],
  ]);
});

test("what was there before Loom had an index is indexed as it starts", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-search-"));
  try {
    let own = await spawnServer(["--agent", "fake"], { dataDir });
    let here = await connectClient(own);
    const { id: projectId } = await here.client.project.add({ path: await repoOfItsOwn() });
    const page = await writePage(projectId, "Notes", ["Barometer falling"], { on: here });
    const said = await chat(projectId, "And the\nbarometer?", here);
    await vi.waitFor(async () =>
      expect((await find("barometer", {}, here)).results).toHaveLength(2),
    );
    page.window.sync.close();
    here.close();
    await own.stop();

    // As the migration leaves a Loom that was there before.
    const db = new DatabaseSync(join(dataDir, "loom.db"));
    db.exec("DELETE FROM search_sources");
    expect(db.prepare("SELECT count(*) AS left FROM search_index").get()).toEqual({ left: 0 });
    db.close();

    own = await spawnServer(["--agent", "fake"], { dataDir });
    here = await connectClient(own);
    const names = { page: page.id, said };
    await vi.waitFor(async () =>
      expect(named((await find("barometer", {}, here)).results, names)).toEqual(["page", "said"]),
    );
    here.close();
    await own.stop();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
}, 20_000);

test("a removed Project takes what is in it out of Search", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Leaving" });
  await writePage(projectId, "Gangway", ["Gangway down"]);
  await vi.waitFor(async () => expect((await find("gangway")).results).toHaveLength(1));
  await loom.client.project.remove({ id: projectId });
  expect((await find("gangway")).results).toEqual([]);
});

test("what is in the Trash is told apart, by what it went there with", async () => {
  const { client } = loom;
  const { id: projectId } = await client.project.add({ name: "Orchard" });
  const kept = await writePage(projectId, "Quince jelly");
  const above = await writePage(projectId, "Old trees");
  const inside = await writePage(projectId, "What they gave", ["Two baskets of quinces"]);
  await client.page.move({
    pageId: inside.id,
    to: { in: { projectId, workspaceId: null, parentId: above.id } },
  });
  const { id: other } = await client.project.add({ name: "Cellar" });
  await client.project.addRepository({ id: other, path: await repoOfItsOwn() });
  const said = await chat(other, "How long does quince keep?");
  await vi.waitFor(async () => expect((await find("quince")).results).toHaveLength(3));
  expect((await find("quince")).inTrash).toEqual([]);

  await client.page.remove({ pageId: above.id });
  await client.project.remove({ id: other });
  const { results, inTrash } = await find("quince");
  expect(named(results, { kept: kept.id, said })).toEqual(["kept"]);
  expect(inTrash.toSorted()).toEqual([above.id, other].toSorted());
  expect((await find("jelly")).inTrash).toEqual([]);

  await client.trash.restore({ id: above.id });
  expect((await find("quince")).results).toHaveLength(2);
  await client.trash.deleteForGood({ ids: [other] });
  expect((await find("quince")).inTrash).toEqual([]);
});

/** A repository no other Project has. */
async function repoOfItsOwn(): Promise<string> {
  const path = await makeRepo(`searched-${crypto.randomUUID().slice(0, 8)}`);
  repos.push(path);
  return path;
}
