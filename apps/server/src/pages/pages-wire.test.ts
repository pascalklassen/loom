// Pages over the wire: what a window writes is kept, and several windows on one
// Page end with the same text, whatever each typed meanwhile.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyListDelta, type Page } from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { rawRequest, spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const morning = new Date(2026, 11, 1, 9);
let server: SpawnedServer;
let repo: string;
let worktrees: string;
beforeAll(async () => {
  repo = await makeRepo("written");
  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees], {
    clock: morning,
  });
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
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
  return client.page.create({ projectId, workspaceId: null });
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

  const plan = await here.client.page.create({ projectId: project.id, workspaceId: null });
  const notes = await here.client.page.create({
    projectId: project.id,
    workspaceId: workspace.id,
  });

  expect(plan).toMatchObject({ projectId: project.id, workspaceId: null, title: "" });
  expect(notes).toMatchObject({ projectId: project.id, workspaceId: workspace.id });
  await vi.waitFor(() => expect(list.pages).toEqual([plan, notes]));
  expect(await textOf(here, plan.id)).toBe("");
});

test("a Page needs a place that is there", async () => {
  const { client } = await connect();
  const { id: projectId } = await client.project.add({ name: "Somewhere" });

  for (const place of [
    { projectId: "nowhere", workspaceId: null },
    { projectId, workspaceId: crypto.randomUUID() },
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
  await client.project.add({ id: page.projectId, name: "Attic" });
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
