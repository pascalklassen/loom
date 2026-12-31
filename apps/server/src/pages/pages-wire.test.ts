// Pages over the wire: what a window writes is kept, and several windows on one
// Page end with the same text, whatever each typed meanwhile.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyListDelta, pagesIn, type Page, type PagePlace, type Workspace } from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const morning = new Date(2026, 11, 1, 9);
let server: SpawnedServer;
let repo: string;
/** What to delete at the end, once no git of the server's is at work in there. */
const folders: string[] = [];
beforeAll(async () => {
  repo = await ownRepo("written");
  const worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  folders.push(worktrees);
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees], {
    clock: morning,
  });
});
afterAll(async () => {
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

const toClose: (() => void)[] = [];
afterEach(() => {
  for (const close of toClose.splice(0)) close();
});

async function connect(options?: { cookie?: string }): Promise<WsClient> {
  const connected = await connectClient(server, options);
  toClose.push(connected.close);
  return connected;
}

async function open(connected: WsClient, pageId: string): Promise<PageWindow> {
  const window = new PageWindow(connected, pageId);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}

/** A new, empty Page in a Project of its own. */
async function newPage({ client }: WsClient, name = "Garden"): Promise<Page> {
  const { id: projectId } = await client.project.add({ name });
  return client.page.create({ projectId, workspaceId: null, parentId: null });
}

/** Follows the list of Pages until its socket closes. */
async function followList({ client }: WsClient) {
  const held: { pages: Page[] } = { pages: [] };
  const events = await client.page.list();
  void (async () => {
    for await (const event of events) {
      held.pages = event.type === "snapshot" ? event.data : applyListDelta(held.pages, event.data);
    }
  })().catch(() => {});
  return held;
}

/** The text the server has: what a window opened now shows. */
async function textOf(connected: WsClient, pageId: string): Promise<string> {
  return (await open(connected, pageId)).text;
}

test("a Page is made empty in a Project or a Workspace, and every window's list shows it", async () => {
  const here = await connect();
  const list = await followList(await connect());
  const project = await here.client.project.add({ path: repo });
  const workspace = await here.client.workspace.create({ projectId: project.id, text: "dig" });

  const plan = await here.client.page.create({
    projectId: project.id,
    workspaceId: null,
    parentId: null,
  });
  const notes = await here.client.page.create({
    projectId: project.id,
    workspaceId: workspace.id,
    parentId: null,
  });

  expect(plan).toMatchObject({ projectId: project.id, workspaceId: null, title: "" });
  expect(notes).toMatchObject({ projectId: project.id, workspaceId: workspace.id });
  await vi.waitFor(() => expect(list.pages).toEqual([plan, notes]));
  expect(await textOf(here, plan.id)).toBe("");
});

test("a Page can be made with its title", async () => {
  const { client } = await connect();
  const { id: projectId } = await client.project.add({ name: "Named" });
  const place = { projectId, workspaceId: null, parentId: null };
  expect(await client.page.create({ ...place, title: "Compost" })).toMatchObject({
    ...place,
    title: "Compost",
  });
});

test("a Page can be made right under another, also where no number is left between two", async () => {
  const connected = await connect();
  const { client } = connected;
  const { id: projectId } = await client.project.add({ name: "In order" });
  const place = { projectId, workspaceId: null, parentId: null };
  const last = await client.page.create({ ...place, title: "last" });
  const made = [await client.page.create({ ...place, title: "0" })];
  // More than a number halves before two are the same.
  for (let nth = 1; nth < 70; nth += 1) {
    made.push(await client.page.create({ ...place, title: `${nth}`, under: made.at(-1)!.id }));
  }
  const list = await followList(connected);
  const here = () => list.pages.filter((page) => page.projectId === projectId);
  await vi.waitFor(() => expect(here()).toHaveLength(71));
  const inOrder = here().toSorted((a, b) => a.position - b.position);
  expect(inOrder.map(({ id }) => id)).toEqual([...made.map(({ id }) => id), last.id]);

  // One that isn't there has it on top.
  const top = await client.page.create({ ...place, under: crypto.randomUUID() });
  await vi.waitFor(() => expect(here()).toHaveLength(72));
  expect(Math.min(...here().map(({ position }) => position))).toBe(top.position);
});

test("a Page needs a place that is there", async () => {
  const { client } = await connect();
  const { id: projectId } = await client.project.add({ name: "Somewhere" });

  for (const place of [
    { projectId: "nowhere", workspaceId: null, parentId: null },
    { projectId, workspaceId: crypto.randomUUID(), parentId: null },
    { projectId, workspaceId: null, parentId: crypto.randomUUID() },
  ]) {
    await expect(client.page.create(place)).rejects.toMatchObject({ code: "NOT_FOUND" });
  }
});

test("what is written stays, title and text, through a restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-pages-"));
  try {
    let own = await spawnServer(["--agent", "fake"], { dataDir });
    const before = await connectClient(own);
    const page = await newPage(before);
    const window = new PageWindow(before, page.id);
    await vi.waitFor(() => expect(window.isOpen).toBe(true));
    window.retitle("Beds");
    window.type("Beans by the fence");
    window.newLine();
    window.type("Peas behind them");
    // Leaving at once sends what is still here.
    window.sync.close();
    await vi.waitFor(async () => {
      expect(await before.client.page.changesSince({ pageId: page.id, version: 0 })).toHaveLength(
        1,
      );
    });
    before.close();
    await own.stop();

    own = await spawnServer(["--agent", "fake"], { dataDir });
    const after = await connectClient(own);
    const again = new PageWindow(after, page.id);
    await vi.waitFor(() => expect(again.isOpen).toBe(true));
    expect(again.title).toBe("Beds");
    expect(again.text).toBe("Beans by the fence\nPeas behind them");
    after.close();
    again.sync.close();
    await own.stop();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("each change is kept with who made it and when", async () => {
  const desk = await connect();
  const page = await newPage(desk);
  const signedIn = await rawRequest(server.port, {
    method: "POST",
    path: "/auth/exchange",
    headers: { origin: server.origin, "content-type": "application/json" },
    body: JSON.stringify({ code: await server.loginCode() }),
  });
  const cookie = String(signedIn.headers["set-cookie"]).split(";")[0]!;
  const phone = await connect({ cookie });
  const { deviceId } = await phone.client.device.self();

  const atDesk = await open(desk, page.id);
  atDesk.type("Call the plumber");
  await vi.waitFor(async () => expect(await textOf(desk, page.id)).toBe("Call the plumber"));
  await server.setClock(new Date(2026, 11, 1, 18));
  const onPhone = await open(phone, page.id);
  onPhone.type("Tuesday: ");

  await vi.waitFor(async () => {
    const changes = (await desk.client.page.changesSince({ pageId: page.id, version: 0 }))!;
    expect(changes.map(({ by, client }) => ({ by, client }))).toEqual([
      { by: { kind: "person" }, client: atDesk.sync.client },
      { by: { kind: "person", deviceId }, client: onPhone.sync.client },
    ]);
    expect(changes.map(({ at }) => new Date(at).getHours())).toEqual([9, 18]);
  });
});

test("two windows type in the same paragraph, and both end with the same text", async () => {
  const [one, two] = [await connect(), await connect()];
  const page = await newPage(one);
  const left = await open(one, page.id);
  left.type("The  goes over the ");
  const right = await open(two, page.id);
  await vi.waitFor(() => expect(right.text).toBe("The  goes over the "));

  // Each types in the middle of the other's typing, without waiting for it.
  left.putCaret(5);
  right.putCaret(20);
  const words = { left: "quick brown fox", right: "lazy dog and on" };
  for (let at = 0; at < words.left.length; at += 1) {
    left.type(words.left[at]!);
    right.type(words.right[at]!);
    await new Promise((resolve) => setTimeout(resolve, 40));
  }

  const whole = "The quick brown fox goes over the lazy dog and on";
  await vi.waitFor(async () => {
    expect(left.text).toBe(whole);
    expect(right.text).toBe(whole);
    expect(await textOf(one, page.id)).toBe(whole);
  });
  // Each caret is still right behind the words typed there.
  expect(left.beforeCaret).toBe("The quick brown fox");
  expect(right.beforeCaret).toBe(whole);
});

test("words typed at the caret by someone else go behind it", async () => {
  const [one, two] = [await connect(), await connect()];
  const page = await newPage(one);
  const left = await open(one, page.id);
  const right = await open(two, page.id);
  left.type("Mine");
  await vi.waitFor(() => expect(right.text).toBe("Mine"));
  right.putCaret(5);
  right.type(" and theirs");
  await vi.waitFor(() => expect(left.text).toBe("Mine and theirs"));
  expect(left.beforeCaret).toBe("Mine");
});

test("two titles typed at once end as the same one in both windows", async () => {
  const [one, two] = [await connect(), await connect()];
  const list = await followList(one);
  const page = await newPage(one);
  const left = await open(one, page.id);
  const right = await open(two, page.id);
  left.retitle("Summer");
  right.retitle("Winter");
  await vi.waitFor(() => {
    const kept = list.pages.find(({ id }) => id === page.id)?.title;
    expect(["Summer", "Winter"]).toContain(kept);
    expect([left.title, right.title]).toEqual([kept, kept]);
  });
});

test("a window that lost the connection takes what it missed, and adds what was typed there", async () => {
  const [one, two] = [await connect(), await connect()];
  const page = await newPage(one);
  const away = await open(two, page.id);
  const here = await open(one, page.id);
  here.type("Bread");
  await vi.waitFor(() => expect(away.text).toBe("Bread"));

  two.close();
  away.putCaret(1);
  away.type("Milk, ");
  here.type(", eggs");
  await vi.waitFor(async () => expect(await textOf(one, page.id)).toBe("Bread, eggs"));
  expect(away.text).toBe("Milk, Bread");

  away.connection = await connect();
  await vi.waitFor(
    () => {
      expect(away.text).toBe("Milk, Bread, eggs");
      expect(here.text).toBe("Milk, Bread, eggs");
    },
    { timeout: 5000 },
  );
});

const insert = (at: number, text: string) => ({
  stepType: "replace",
  from: at,
  to: at,
  slice: { content: [{ type: "text", text }] },
});

test("steps are taken once, against the newest version, and whole or not at all", async () => {
  const { client, ...rest } = await connect();
  const page = await newPage({ client, ...rest });
  const typed = { pageId: page.id, client: "a", version: 0, steps: [insert(1, "Once")] };
  expect(await client.page.write(typed)).toEqual({ accepted: true });
  // The answer was lost, so it is sent again.
  expect(await client.page.write(typed)).toEqual({ accepted: false });

  const refused = [
    [insert(5, "."), insert(99, "nowhere")],
    [insert(5, "."), { stepType: "unheard-of" }],
    [insert(0, "text outside every block")],
  ];
  for (const steps of refused) {
    await expect(client.page.write({ ...typed, version: 1, steps })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }
  expect(await textOf({ client, ...rest }, page.id)).toBe("Once");
  // A copy ahead of the server, as after a restored backup, has to be taken anew.
  expect(await client.page.changesSince({ pageId: page.id, version: 7 })).toBeNull();
});

test("a removed Project's Pages come back with it, and aren't another's of that name", async () => {
  const connected = await connect();
  const { client } = connected;
  const page = await newPage(connected, "Attic");
  const window = await open(connected, page.id);
  window.type("Boxes");
  await vi.waitFor(async () => expect(await textOf(connected, page.id)).toBe("Boxes"));

  await client.project.remove({ id: page.projectId });
  const other = await client.project.add({ name: "Attic" });
  expect(other.id).not.toBe(page.projectId);
  await client.trash.restore({ id: page.projectId });
  expect(await textOf(connected, page.id)).toBe("Boxes");
});

const said = (text: string, href?: string) => ({
  type: "text",
  text,
  ...(href === undefined ? {} : { marks: [{ type: "link", attrs: { href } }] }),
});
const line = (...content: object[]) => ({ type: "paragraph", content });

test("a callout, code, a table and a link are kept, but no link that could run something", async () => {
  const connected = await connect();
  const { client } = connected;
  const page = await newPage(connected);
  const cell = (text: string) => ({ type: "tableCell", content: [line(said(text))] });
  const add = (version: number, ...content: object[]) => ({
    pageId: page.id,
    client: "a",
    version,
    steps: [{ stepType: "replace", from: 0, to: 0, slice: { content } }],
  });
  const kinds = [
    { type: "callout", attrs: { icon: "🌱" }, content: [line(said("Water early"))] },
    { type: "codeBlock", attrs: { language: "ts" }, content: [said("const a = 1;\n  a;")] },
    { type: "table", content: [{ type: "tableRow", content: [cell("Beans"), cell("May")] }] },
    line(said("the guide", "https://garden.example/beans")),
  ];
  expect(await client.page.write(add(0, ...kinds))).toEqual({ accepted: true });
  expect(await textOf(connected, page.id)).toBe(
    ["Water early", "const a = 1;\n  a;", "Beans", "May", "the guide", ""].join("\n"),
  );

  for (const href of [
    "javascript:alert(1)",
    " java\nscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "file:///etc/passwd",
    "/settings",
  ]) {
    const step = client.page.write(add(1, line(said("the guide", href))));
    await expect(step).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
});

/** Makes a Page with this title, directly in the Project unless told. */
async function titled(
  { client }: WsClient,
  projectId: string,
  title: string,
  place: Partial<PagePlace> = {},
): Promise<Page> {
  const page = await client.page.create({ projectId, workspaceId: null, parentId: null, ...place });
  await client.page.update({ pageId: page.id, client: "test", title });
  return { ...page, title };
}

/** A repository of a test's own. */
async function ownRepo(name: string): Promise<string> {
  const path = await makeRepo(name);
  folders.push(dirname(path));
  return path;
}

async function workspaceIs(
  { client }: WsClient,
  workspaceId: string,
  state: Workspace["state"],
): Promise<void> {
  await vi.waitFor(async () => {
    const list = await client.workspace.list();
    for await (const event of list) {
      if (event.type !== "snapshot") continue;
      expect(event.data.find(({ id }) => id === workspaceId)?.state).toBe(state);
      return;
    }
  }, 10_000);
}

async function closeWorkspace(connected: WsClient, workspaceId: string): Promise<void> {
  // One whose Worktree is still being made can't be closed yet.
  await workspaceIs(connected, workspaceId, "open");
  await connected.client.workspace.close({ workspaceId, discard: true });
  await workspaceIs(connected, workspaceId, "closed");
}

/** What a place holds, by title, as a window's list has it. */
const titlesIn = (pages: readonly Page[], place: PagePlace) =>
  pagesIn(pages, place).map(({ title }) => title);
const directlyIn = (projectId: string): PagePlace => ({
  projectId,
  workspaceId: null,
  parentId: null,
});
const inside = ({ id, projectId, workspaceId }: Page): PagePlace => ({
  projectId,
  workspaceId,
  parentId: id,
});

test("a new Page goes on top of its like, in a Project and inside a Page", async () => {
  const desk = await connect();
  const list = await followList(await connect());
  const { id: projectId } = await desk.client.project.add({ name: "Tree" });
  const older = await titled(desk, projectId, "Older");
  await titled(desk, projectId, "Newer");
  await titled(desk, projectId, "First inside", { parentId: older.id });
  await titled(desk, projectId, "Second inside", { parentId: older.id });
  await vi.waitFor(() => {
    expect(titlesIn(list.pages, directlyIn(projectId))).toEqual(["Newer", "Older"]);
    expect(titlesIn(list.pages, inside(older))).toEqual(["Second inside", "First inside"]);
  });
});

test("Pages are put in order one beside the other, and every window has the same order after a restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-pages-"));
  try {
    let own = await spawnServer(["--agent", "fake"], { dataDir });
    const before = await connectClient(own);
    const { id: projectId } = await before.client.project.add({ name: "Order" });
    const [c, b, a] = [
      await titled(before, projectId, "C"),
      await titled(before, projectId, "B"),
      await titled(before, projectId, "A"),
    ];
    const list = await followList(before);
    const move = async (page: Page, beside: Page, edge: "before" | "after", then: string) => {
      await before.client.page.move({ pageId: page.id, to: { beside: beside.id, edge } });
      await vi.waitFor(() =>
        expect(titlesIn(list.pages, directlyIn(projectId)).join("")).toBe(then),
      );
    };
    await move(a, b, "after", "BAC");
    await move(c, b, "before", "CBA");
    await move(b, a, "after", "CAB");
    // Between the same two until no number lies between theirs.
    for (let turn = 0; turn < 40; turn += 1) {
      await before.client.page.move({ pageId: a.id, to: { beside: c.id, edge: "after" } });
      await before.client.page.move({ pageId: b.id, to: { beside: c.id, edge: "after" } });
    }
    await vi.waitFor(() => {
      expect(titlesIn(list.pages, directlyIn(projectId))).toEqual(["C", "B", "A"]);
    });
    before.close();
    await own.stop();

    own = await spawnServer(["--agent", "fake"], { dataDir });
    const after = await connectClient(own);
    const again = await followList(after);
    await vi.waitFor(() =>
      expect(titlesIn(again.pages, directlyIn(projectId))).toEqual(["C", "B", "A"]),
    );
    after.close();
    await own.stop();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test("a Page moves to another Page, Project and Workspace, with everything inside it", async () => {
  const desk = await connect();
  const list = await followList(await connect());
  const { client } = desk;
  const { id: gardenId } = await client.project.add({ name: "Beds" });
  const code = await client.project.add({ path: await ownRepo("moved-to") });
  const workspace = await client.workspace.create({ projectId: code.id, text: "Beans" });
  const top = await titled(desk, gardenId, "Top");
  const middle = await titled(desk, gardenId, "Middle", { parentId: top.id });
  const deep = await titled(desk, gardenId, "Deep", { parentId: middle.id });
  const other = await titled(desk, gardenId, "Other");
  const writtenAt = () => list.pages.find(({ id }) => id === middle.id)?.updatedAt;
  await vi.waitFor(() => expect(list.pages.some(({ id }) => id === other.id)).toBe(true));
  const written = writtenAt();
  await server.setClock(new Date(2026, 11, 2, 9));
  const placeOf = (page: Page) => {
    const { projectId, workspaceId, parentId } = list.pages.find(({ id }) => id === page.id)!;
    return { projectId, workspaceId, parentId };
  };

  await client.page.move({ pageId: middle.id, to: { in: inside(other) } });
  await vi.waitFor(() => expect(placeOf(middle)).toEqual(inside(other)));
  expect(placeOf(deep)).toEqual(inside(middle));

  // Into a Workspace of another Project, on top of what is there.
  const there = { projectId: code.id, workspaceId: workspace.id, parentId: null };
  await titled(desk, code.id, "Already there", there);
  await client.page.move({ pageId: middle.id, to: { in: there } });
  await vi.waitFor(() => {
    expect(placeOf(middle)).toEqual(there);
    expect(placeOf(deep)).toEqual({ ...there, parentId: middle.id });
    expect(titlesIn(list.pages, there)).toEqual(["Middle", "Already there"]);
  });
  // Moving isn't writing.
  expect(writtenAt()).toBe(written);

  // Beside another is where that one is.
  await client.page.move({ pageId: middle.id, to: { beside: top.id, edge: "after" } });
  await vi.waitFor(() => {
    expect(placeOf(middle)).toEqual(directlyIn(gardenId));
    expect(placeOf(deep)).toEqual(inside({ ...middle, ...directlyIn(gardenId) }));
    expect(titlesIn(list.pages, directlyIn(gardenId))).toEqual(["Other", "Top", "Middle"]);
  });
  await client.project.remove({ id: code.id });
});

test("a Page can't be moved into itself, into anything in it, or to a place that isn't there", async () => {
  const desk = await connect();
  const { client } = desk;
  const { id: projectId } = await client.project.add({ name: "Loops" });
  const top = await titled(desk, projectId, "Top");
  const middle = await titled(desk, projectId, "Middle", { parentId: top.id });
  const deep = await titled(desk, projectId, "Deep", { parentId: middle.id });

  for (const to of [
    { in: inside(top) },
    { in: inside(deep) },
    { beside: middle.id, edge: "before" as const },
    { beside: top.id, edge: "after" as const },
  ]) {
    await expect(client.page.move({ pageId: top.id, to })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  }
  const nowhere = crypto.randomUUID();
  for (const to of [
    { in: { projectId: "nowhere", workspaceId: null, parentId: null } },
    { in: { projectId, workspaceId: nowhere, parentId: null } },
    { in: { projectId, workspaceId: null, parentId: nowhere } },
    { beside: nowhere, edge: "before" as const },
  ]) {
    await expect(client.page.move({ pageId: top.id, to })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  }
  const list = await followList(desk);
  await vi.waitFor(() => expect(titlesIn(list.pages, directlyIn(projectId))).toEqual(["Top"]));
});

test("a closed Workspace's Pages are read, and moved to the Project, but it takes no more", async () => {
  const desk = await connect();
  const { client } = desk;
  const project = await client.project.add({ path: await ownRepo("closing") });
  const workspace = await client.workspace.create({ projectId: project.id, text: "Paths" });
  const place = { projectId: project.id, workspaceId: workspace.id, parentId: null };
  const notes = await titled(desk, project.id, "Notes", place);
  const more = await titled(desk, project.id, "More", { ...place, parentId: notes.id });
  const other = await titled(desk, project.id, "Other");
  const window = await open(desk, notes.id);
  window.type("Gravel first");
  await vi.waitFor(async () => expect(await textOf(desk, notes.id)).toBe("Gravel first"));
  await closeWorkspace(desk, workspace.id);

  expect(await textOf(desk, notes.id)).toBe("Gravel first");
  for (const to of [
    { in: place },
    { in: inside(notes) },
    { beside: notes.id, edge: "after" as const },
  ]) {
    await expect(client.page.move({ pageId: other.id, to })).rejects.toMatchObject({
      code: "CONFLICT",
    });
  }
  await expect(client.page.create({ ...place, parentId: notes.id })).rejects.toMatchObject({
    code: "CONFLICT",
  });

  await client.page.move({ pageId: notes.id, to: { in: directlyIn(project.id) } });
  const list = await followList(desk);
  await vi.waitFor(() => {
    expect(titlesIn(list.pages, directlyIn(project.id))).toEqual(["Notes", "Other"]);
    expect(list.pages.find(({ id }) => id === more.id)).toMatchObject({
      workspaceId: null,
      parentId: notes.id,
    });
  });
});

test("a Page takes all the width on every device, and that is no change to what it says", async () => {
  const desk = await connect();
  const { client } = desk;
  const list = await followList(await connect());
  const page = await newPage(desk, "Long tables");
  expect(page.wide).toBe(false);
  const versions = await client.page.versions({ pageId: page.id });

  expect(await client.page.setWide({ pageId: page.id, wide: true })).toEqual({
    ...page,
    wide: true,
  });
  const inList = () => list.pages.find(({ id }) => id === page.id);
  await vi.waitFor(() => expect(inList()?.wide).toBe(true));
  expect(await client.page.versions({ pageId: page.id })).toEqual(versions);

  await client.page.setWide({ pageId: page.id, wide: false });
  await vi.waitFor(() => expect(inList()?.wide).toBe(false));

  await client.page.remove({ pageId: page.id });
  await expect(client.page.setWide({ pageId: page.id, wide: true })).rejects.toMatchObject({
    code: "CONFLICT",
  });
});

test("a Page is locked on every device, which no Version has, and a Database can't be", async () => {
  const desk = await connect();
  const { client } = desk;
  const list = await followList(await connect());
  const page = await newPage(desk, "Contract");
  const versions = await client.page.versions({ pageId: page.id });

  expect(await client.page.setLocked({ pageId: page.id, locked: true })).toEqual({
    ...page,
    locked: true,
  });
  const inList = () => list.pages.find(({ id }) => id === page.id);
  await vi.waitFor(() => expect(inList()?.locked).toBe(true));
  expect(await client.page.versions({ pageId: page.id })).toEqual(versions);
  // What a window had typed before it heard of the lock isn't lost.
  await client.page.update({ pageId: page.id, client: "late", nth: 1, title: "The contract" });
  await vi.waitFor(() => expect(inList()?.title).toBe("The contract"));
  // A copy is there to be written in.
  expect((await client.page.duplicate({ pageId: page.id })).locked).toBeUndefined();

  expect(await client.page.setLocked({ pageId: page.id, locked: false })).not.toHaveProperty(
    "locked",
  );

  const { projectId } = page;
  const table = await client.page.create({ ...directlyIn(projectId), database: true });
  await expect(client.page.setLocked({ pageId: table.id, locked: true })).rejects.toMatchObject({
    code: "CONFLICT",
  });
});

test("a Page's icon is one emoji, one of Loom's own, or none, and is kept with who picked it", async () => {
  const desk = await connect();
  const { client } = desk;
  const list = await followList(await connect());
  const page = await newPage(desk, "Icons");
  expect(page.icon).toBeNull();
  const iconInList = () => list.pages.find(({ id }) => id === page.id)?.icon;

  for (const icon of ["🌱", "❤️", "🧑‍🌾", "🇩🇪", ":sprout:", ":sprout/green:"]) {
    await client.page.setIcon({ pageId: page.id, icon });
    await vi.waitFor(() => expect(iconInList()).toBe(icon));
  }
  for (const icon of ["", "a", "🌱🌱", "<b>", "sprout", ":sprout/beige:"]) {
    await expect(client.page.setIcon({ pageId: page.id, icon })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  }
  await client.page.setIcon({ pageId: page.id, icon: null });
  await vi.waitFor(() => expect(iconInList()).toBeNull());
});

test("what several Pages begin with leaves out one in the Trash", async () => {
  const desk = await connect();
  const { client } = desk;
  const [there, gone] = [await newPage(desk, "Fence"), await newPage(desk, "Shed")];
  const window = await open(desk, there.id);
  window.type("Two posts are rotten.");
  await client.page.remove({ pageId: gone.id });
  await vi.waitFor(async () =>
    expect(await client.page.glances({ pageIds: [gone.id, there.id] })).toEqual([
      { id: there.id, picture: null, words: "Two posts are rotten." },
    ]),
  );
  const openings = await client.page.openings({ pageIds: [gone.id, there.id] });
  expect(openings).toMatchObject([{ id: there.id, goesOn: false }]);
  expect(JSON.stringify(openings[0]!.doc)).toContain("Two posts are rotten.");
});
