// The links in Pages over the wire: every list says to which Pages a Page links, as
// soon as its text is kept, whatever changed that text; links to Workspaces, chats and
// files stay whatever becomes of the text and of what they lead to; and Search finds a
// Page by the names its links show.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyListDelta, type LinkTarget, type Page, type PagePlace } from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

// Some start a server of their own, twice: on a busy machine that is close to the usual 5 s.
vi.setConfig({ testTimeout: 30_000 });

let server: SpawnedServer;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 9, 1, 9) });
});
afterAll(async () => {
  await server?.stop();
});

const toClose: (() => void)[] = [];
afterEach(() => {
  for (const close of toClose.splice(0)) close();
});

/** A window that keeps the list of Pages live. */
async function openLoom(on = server) {
  const connected = await connectClient(on);
  toClose.push(connected.close);
  let pages: Page[] = [];
  const events = await connected.client.page.list();
  void (async () => {
    for await (const event of events) {
      pages = event.type === "snapshot" ? event.data : applyListDelta(pages, event.data);
    }
  })().catch(() => {});
  return {
    ...connected,
    /** The titles of the Pages that link to this one, as the list has them. */
    linkedFrom: (id: string) =>
      pages.filter(({ linksTo }) => linksTo.includes(id)).map(({ title }) => title),
  };
}

async function open(connected: WsClient, pageId: string): Promise<PageWindow> {
  const window = new PageWindow(connected, pageId);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}

const titled = ({ client }: WsClient, place: PagePlace, title: string): Promise<Page> =>
  client.page.create({ ...place, title });

async function garden(loom: WsClient, name = "Garden") {
  const { id: projectId } = await loom.client.project.add({ name });
  const place = { projectId, workspaceId: null, parentId: null };
  const beds = await titled(loom, place, "Beds");
  const beans = await titled(loom, place, "Beans");
  return { projectId, place, beds, beans };
}

test("the list says whom a Page links to as soon as its text does, each once", async () => {
  const loom = await openLoom();
  const { beds, beans, place } = await garden(loom);
  const tools = await titled(loom, place, "Tools");

  const window = await open(loom, beds.id);
  window.type("First ");
  window.link(beans.id);
  window.type(" and once more ");
  window.link(beans.id);
  const other = await open(loom, tools.id);
  other.link(beans.id);
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual(["Beds", "Tools"]));
  expect(loom.linkedFrom(beds.id)).toEqual([]);

  // One of two links goes, and the Page still links there; then the other.
  window.unlink(beans.id);
  window.type("!");
  await vi.waitFor(async () => {
    expect((await open(loom, beds.id)).text).toContain("!");
  });
  expect(loom.linkedFrom(beans.id)).toEqual(["Beds", "Tools"]);
  window.unlink(beans.id);
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual(["Tools"]));
});

test("links go and come with what a Version said, and with the Trash", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { beds, beans } = await garden(loom);
  const window = await open(loom, beds.id);
  window.link(beans.id);
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual(["Beds"]));

  const [withLink] = await client.page.versions({ pageId: beds.id });
  await server.setClock(new Date(2026, 9, 1, 11));
  window.unlink(beans.id);
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual([]));
  await client.page.restore({ pageId: beds.id, versionId: withLink!.id });
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual(["Beds"]));

  // A Page in the Trash links nowhere, and comes back with its links.
  await client.page.remove({ pageId: beds.id });
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual([]));
  await client.trash.restore({ id: beds.id });
  await vi.waitFor(() => expect(loom.linkedFrom(beans.id)).toEqual(["Beds"]));

  // The Page it leads to may go, for good too: the link stays.
  await client.page.remove({ pageId: beans.id });
  await client.trash.deleteForGood({ ids: [beans.id] });
  window.type(" stays");
  await vi.waitFor(async () => {
    expect((await open(loom, beds.id)).text).toContain("stays");
  });
  expect(loom.linkedFrom(beans.id)).toEqual(["Beds"]);
});

test("links are there after a restart, with what was typed last", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-links-"));
  let own = await spawnServer(["--agent", "fake"], { dataDir });
  try {
    const before = await openLoom(own);
    const { beds, beans } = await garden(before);
    const window = await open(before, beds.id);
    window.link(beans.id);
    await vi.waitFor(() => expect(before.linkedFrom(beans.id)).toEqual(["Beds"]));
    window.sync.close();
    before.close();
    await own.stop();

    own = await spawnServer(["--agent", "fake"], { dataDir });
    const after = await openLoom(own);
    await vi.waitFor(() => expect(after.linkedFrom(beans.id)).toEqual(["Beds"]));
  } finally {
    await own.stop();
  }
});

test("a link leads to a Page by its id, and nothing else is taken for one", async () => {
  const loom = await openLoom();
  const { beds } = await garden(loom);
  for (const id of ["", "beans", "javascript:alert(1)", null]) {
    const step = loom.client.page.write({
      pageId: beds.id,
      client: "a",
      version: 0,
      steps: [
        {
          stepType: "replace",
          from: 1,
          to: 1,
          slice: { content: [{ type: "pageLink", attrs: { id } }] },
        },
      ],
    });
    await expect(step).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
});

/** A Workspace and a chat of this Project, and links to them, to a file and to lines of one. */
async function linkedWork({ client }: WsClient, projectId: string) {
  const work = await client.workspace.create({ projectId, name: "Trellis" });
  const chat = await client.session.create({ projectId, text: "Which soil" });
  const file = { kind: "file", projectId, path: "plans/bed map.ts" } as const;
  const links: LinkTarget[] = [
    { kind: "workspace", id: work.id },
    { kind: "chat", id: chat.id },
    { ...file, lines: null },
    { ...file, lines: { from: 4, to: 9 } },
  ];
  return links;
}

/** A Project with a repository, so that it has Workspaces, chats and files. */
async function shed(loom: WsClient, name: string) {
  const { id } = await loom.client.project.add({ name, path: await makeRepo(name.toLowerCase()) });
  const place = { projectId: id, workspaceId: null, parentId: null };
  return { projectId: id, page: await titled(loom, place, "Plan") };
}

test("links to Workspaces, chats and files stay through Versions, the Trash and a restart", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-links-"));
  const clock = new Date(2026, 9, 1, 9);
  let own = await spawnServer(["--agent", "fake"], { dataDir, clock });
  try {
    const loom = await openLoom(own);
    const { client } = loom;
    const { projectId, page } = await shed(loom, "Shed");
    const links = await linkedWork(loom, projectId);
    const window = await open(loom, page.id);
    const kept = (text: string) =>
      vi.waitFor(async () => {
        const other = await open(loom, page.id);
        expect(other.text).toBe(text);
        return other.linkTargets;
      });
    window.type("See ");
    for (const link of links) window.link(link);
    window.type("!");
    expect(await kept("See !")).toEqual(links);
    // They are no links to Pages.
    expect(
      (await client.page.create({ projectId, workspaceId: null, parentId: null })).linksTo,
    ).toEqual([]);

    const [withLinks] = await client.page.versions({ pageId: page.id });
    await own.setClock(new Date(2026, 9, 1, 11));
    for (const link of links) window.unlink(link);
    window.type("!");
    expect(await kept("See !!")).toEqual([]);
    await client.page.restore({ pageId: page.id, versionId: withLinks!.id });
    expect(await kept("See !")).toEqual(links);

    await client.page.remove({ pageId: page.id });
    await client.trash.restore({ id: page.id });
    expect(await kept("See !")).toEqual(links);

    window.sync.close();
    loom.close();
    await own.stop();
    own = await spawnServer(["--agent", "fake"], { dataDir, clock });
    const after = await openLoom(own);
    expect((await open(after, page.id)).linkTargets).toEqual(links);
  } finally {
    await own.stop();
  }
});

test("a link to a Workspace, a chat or a file holds nothing but where it leads", async () => {
  const loom = await openLoom();
  const { beds, projectId } = await garden(loom);
  const file = { projectId, path: "src/a.ts", lines: null, words: null };
  const links: [type: string, attrs: Record<string, unknown>][] = [
    ["workspaceLink", { id: "trellis" }],
    ["chatLink", { id: "javascript:alert(1)" }],
    ["fileLink", { ...file, projectId: "" }],
    ...[
      "",
      "/etc/passwd",
      "../a.ts",
      "src/../../a.ts",
      "src//a.ts",
      "./a.ts",
      "a\\..\\b",
      "a\0b",
    ].map((path): [string, Record<string, unknown>] => ["fileLink", { ...file, path }]),
    ["fileLink", { ...file, lines: { from: 0, to: 2 } }],
    ["fileLink", { ...file, lines: { from: 5, to: 4 } }],
    ["fileLink", { ...file, lines: { from: 1, to: 2, more: "words" } }],
    ["fileLink", { ...file, lines: { from: 1, to: 2 }, words: "a".repeat(10_001) }],
  ];
  const write = (type: string, attrs: Record<string, unknown>) =>
    loom.client.page.write({
      pageId: beds.id,
      client: "a",
      version: 0,
      steps: [{ stepType: "replace", from: 1, to: 1, slice: { content: [{ type, attrs }] } }],
    });
  for (const [type, attrs] of links) {
    await expect(write(type, attrs)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  }
  expect((await write("fileLink", file)).accepted).toBe(true);
});

test("Search finds a Page by the names its links show now", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { beds, beans } = await garden(loom, "Searched");
  const find = async (text: string) =>
    (await client.search.find({ text, projectId: null, recent: [] })).results
      .filter(({ id }) => id === beds.id)
      .map(({ by, passage }) => [by, passage]);

  const window = await open(loom, beds.id);
  window.type("Sow ");
  window.link(beans.id);
  window.type(" in May");
  await client.page.update({ pageId: beans.id, client: "test", title: "Runner beans" });
  const line = "Sow Runner beans in May";
  await vi.waitFor(async () => expect(await find("runner")).toEqual([["text", line]]));
  // Words of the text and of the name together, a short one too.
  expect(await find("runner sow be")).toEqual([["text", line]]);

  await client.page.update({ pageId: beans.id, client: "test", title: "Climbers" });
  expect(await find("runner")).toEqual([]);
  // A deleted Page keeps its name in the link.
  await client.page.remove({ pageId: beans.id });
  expect(await find("climbers")).toEqual([["text", "Sow Climbers in May"]]);
  await client.trash.deleteForGood({ ids: [beans.id] });
  expect(await find("climbers")).toEqual([]);
  expect(await find("sow")).toEqual([["text", "Sow  in May"]]);
});

test("Search finds a Page by the files, Workspaces and chats it links to", async () => {
  const loom = await openLoom();
  const { client } = loom;
  const { projectId, page } = await shed(loom, "Orchard");
  const links = await linkedWork(loom, projectId);
  const find = async (text: string) =>
    (await client.search.find({ text, projectId: null, recent: [] })).results
      .filter(({ id }) => id === page.id)
      .map(({ passage }) => passage);

  const window = await open(loom, page.id);
  const [toWork, toChat, , toLines] = links;
  window.type("Per ");
  window.link(toLines!);
  window.type(" and ");
  window.link(toWork!);
  window.type(" and ");
  window.link(toChat!);
  const line = ["Per bed map.ts:4–9 and Trellis and Which soil"];
  await vi.waitFor(async () => expect(await find("bed map.ts")).toEqual(line));
  expect(await find("trell")).toEqual(line);
  // Words of the text and of a name together.
  expect(await find("per which soil")).toEqual(line);

  window.unlink(toWork!);
  window.unlink(toLines!);
  await vi.waitFor(async () => expect(await find("trell")).toEqual([]));
  expect(await find("bed map")).toEqual([]);
  expect(await find("soil")).toEqual(["Per  and  and Which soil"]);
});
