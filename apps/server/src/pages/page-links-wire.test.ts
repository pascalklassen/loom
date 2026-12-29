// Links from Page to Page over the wire: every list says whom a Page links to, as
// soon as its text is kept, whatever changed that text, and Search finds a Page by
// the names its links show.

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyListDelta, type Page, type PagePlace } from "@loom/contract";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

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
