// A Page's history over the wire: which Versions there are, what they say, how
// long they stay, and going back to one while others type.

import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { insideOf, type Page, type PageVersion } from "@loom/contract";
import { readPage } from "@loom/pages";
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

async function connect(): Promise<WsClient> {
  const connected = await connectClient(server);
  toClose.push(connected.close);
  return connected;
}

async function open(connected: WsClient, pageId: string): Promise<PageWindow> {
  const window = new PageWindow(connected, pageId);
  toClose.push(() => window.sync.close());
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}

async function newPage({ client }: WsClient): Promise<Page> {
  const { id: projectId } = await client.project.add({ name: "Garden" });
  return client.page.create({ projectId, workspaceId: null, parentId: null });
}

/** The words of a text, a line for each block. */
const wordsOf = (doc: unknown) => {
  const node = readPage(doc);
  return node.textBetween(0, node.content.size, "\n");
};

/** What the server has now. */
async function said({ client }: WsClient, pageId: string) {
  const [newest] = await client.page.versions({ pageId });
  const { content } = await client.page.version({ pageId, versionId: newest!.id });
  return { title: content.title, text: wordsOf(content.doc) };
}

/** Types there, and waits for the server to have it. */
async function type(connected: WsClient, window: PageWindow, page: Page, words: string) {
  window.type(words);
  await vi.waitFor(async () => {
    expect((await said(connected, page.id)).text).toBe(window.text);
  });
}

/** A history in short: when, and what each Version says. */
async function history({ client }: WsClient, pageId: string) {
  const versions = await client.page.versions({ pageId });
  return Promise.all(
    versions.map(async ({ id, at, reason }) => {
      const { content } = await client.page.version({ pageId, versionId: id });
      const when = new Date(at);
      const minutes = String(when.getMinutes()).padStart(2, "0");
      return [
        `${when.getMonth() + 1}/${when.getDate()} ${when.getHours()}:${minutes}`,
        wordsOf(content.doc),
        ...(reason ? [reason.type] : []),
      ].join(" | ");
    }),
  );
}

const versionSaying = async ({ client }: WsClient, pageId: string, words: string) => {
  const versions = await client.page.versions({ pageId });
  for (const version of versions) {
    const { content } = await client.page.version({ pageId, versionId: version.id });
    if (wordsOf(content.doc) === words) return version;
  }
  throw new Error(`No Version says "${words}"`);
};

test("a sitting is one Version, title and text, and a pause starts the next", async () => {
  const here = await connect();
  await server.setClock(new Date(2026, 9, 1, 9));
  const page = await newPage(here);
  const window = await open(here, page.id);
  window.retitle("Beds");
  await type(here, window, page, "Beans");
  await server.setClock(new Date(2026, 9, 1, 9, 20));
  await type(here, window, page, " by the fence");
  expect(await history(here, page.id)).toEqual(["10/1 9:20 | Beans by the fence"]);

  await server.setClock(new Date(2026, 9, 1, 14));
  window.retitle("Beds 2027");
  await type(here, window, page, ", peas behind");
  expect(await history(here, page.id)).toEqual([
    "10/1 14:00 | Beans by the fence, peas behind",
    "10/1 9:20 | Beans by the fence",
  ]);

  const [now, first] = (await here.client.page.versions({ pageId: page.id })) as [
    PageVersion,
    PageVersion,
  ];
  expect(now).toMatchObject({ by: { kind: "person" }, reason: null });
  const opened = await here.client.page.version({ pageId: page.id, versionId: now.id });
  expect(opened.content.title).toBe("Beds 2027");
  expect(opened.before?.title).toBe("Beds");
  expect(wordsOf(opened.before?.doc)).toBe("Beans by the fence");
  const earliest = await here.client.page.version({ pageId: page.id, versionId: first.id });
  expect(earliest.before).toBeNull();
});

test("going back adds a Version, and what was typed meanwhile is the one before", async () => {
  const [here, there] = [await connect(), await connect()];
  await server.setClock(new Date(2026, 9, 2, 9));
  const page = await newPage(here);
  const mine = await open(here, page.id);
  mine.retitle("Shopping");
  await type(here, mine, page, "Bread");
  const old = await versionSaying(here, page.id, "Bread");
  await server.setClock(new Date(2026, 9, 2, 12));
  mine.retitle("List");
  await type(here, mine, page, ", eggs");

  const theirs = await open(there, page.id);
  theirs.putCaret(theirs.text.length + 1);
  await type(there, theirs, page, " and milk");
  const answer = await here.client.page.restore({ pageId: page.id, versionId: old.id });
  expect(answer).toMatchObject({ restored: true, asks: [], left: [] });

  // Every open window has it, without being taken anew.
  await vi.waitFor(() => {
    expect([mine.text, theirs.text]).toEqual(["Bread", "Bread"]);
    expect([mine.title, theirs.title]).toEqual(["Shopping", "Shopping"]);
  });
  const [restored] = await here.client.page.versions({ pageId: page.id });
  expect(restored!.reason).toEqual({ type: "restored", at: old.at });
  // What is typed next isn't part of it, however soon.
  await type(there, theirs, page, "!");
  expect(await history(here, page.id)).toEqual([
    "10/2 12:00 | Bread!",
    "10/2 12:00 | Bread | restored",
    "10/2 12:00 | Bread, eggs and milk",
    "10/2 9:00 | Bread",
  ]);
});

test("going back to what the Page says already changes nothing", async () => {
  const here = await connect();
  const page = await newPage(here);
  await type(here, await open(here, page.id), page, "Bread");
  const [now] = await here.client.page.versions({ pageId: page.id });
  expect(await here.client.page.restore({ pageId: page.id, versionId: now!.id })).toEqual({
    restored: false,
    asks: [],
    left: [],
    changes: [],
  });
  expect(await here.client.page.versions({ pageId: page.id })).toHaveLength(1);
});

test("a Version has the Page's icon too, and going back brings it back or takes it away", async () => {
  const here = await connect();
  await server.setClock(new Date(2026, 9, 3, 9));
  const page = await newPage(here);
  await type(here, await open(here, page.id), page, "Bread");
  const plain = await versionSaying(here, page.id, "Bread");
  await server.setClock(new Date(2026, 9, 3, 12));
  await here.client.page.setIcon({ pageId: page.id, icon: "🥖" });
  const [withIcon] = await here.client.page.versions({ pageId: page.id });
  expect(
    await here.client.page.version({ pageId: page.id, versionId: withIcon!.id }),
  ).toMatchObject({ content: { icon: "🥖" }, before: { icon: null } });

  const iconAfter = async (versionId: number) => {
    expect(await here.client.page.restore({ pageId: page.id, versionId })).toMatchObject({
      restored: true,
    });
    const [newest] = await here.client.page.versions({ pageId: page.id });
    expect(newest!.reason).toMatchObject({ type: "restored" });
    const now = await here.client.page.version({ pageId: page.id, versionId: newest!.id });
    return now.content.icon;
  };
  expect(await iconAfter(plain.id)).toBeNull();
  expect(await iconAfter(withIcon!.id)).toBe("🥖");
});

test("a Page inside another keeps its Versions through a move and the Trash, and goes back in its place", async () => {
  const here = await connect();
  await server.setClock(new Date(2026, 9, 4, 9));
  const [garden, shed] = [await newPage(here), await newPage(here)];
  const beds = await here.client.page.create(insideOf(garden));
  const beans = await here.client.page.create(insideOf(beds));
  const window = await open(here, beds.id);
  await type(here, window, beds, "Beans");
  const old = await versionSaying(here, beds.id, "Beans");
  await server.setClock(new Date(2026, 9, 4, 12));
  await type(here, window, beds, ", peas");
  const versions = await here.client.page.versions({ pageId: beds.id });
  expect(versions).toHaveLength(2);

  // A Version is what the Page says, not where it is: a move is none, however late.
  await server.setClock(new Date(2026, 9, 4, 18));
  await here.client.page.move({ pageId: beds.id, to: { in: insideOf(shed) } });
  await here.client.page.remove({ pageId: garden.id });
  await here.client.page.remove({ pageId: shed.id });
  expect(await here.client.page.versions({ pageId: beds.id })).toEqual(versions);
  await expect(
    here.client.page.restore({ pageId: beds.id, versionId: old.id }),
  ).rejects.toMatchObject({ code: "CONFLICT" });

  await here.client.trash.restore({ id: shed.id });
  expect(await here.client.page.versions({ pageId: beds.id })).toEqual(versions);
  await here.client.page.restore({ pageId: beds.id, versionId: old.id });
  expect(await history(here, beds.id)).toEqual([
    "10/4 18:00 | Beans | restored",
    "10/4 12:00 | Beans, peas",
    "10/4 9:00 | Beans",
  ]);
  const list = await here.client.page.list();
  for await (const event of list) {
    if (event.type !== "snapshot") continue;
    const parentOf = (id: string) => event.data.find((each) => each.id === id)?.parentId;
    expect([parentOf(beds.id), parentOf(beans.id)]).toEqual([shed.id, beds.id]);
    break;
  }

  // Deleted for good, its history goes with it.
  await here.client.page.remove({ pageId: beds.id });
  await here.client.trash.deleteForGood({ ids: [beds.id] });
  await expect(here.client.page.versions({ pageId: beds.id })).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

test("a Version of another Page, or one that is gone, can't be opened or restored", async () => {
  const here = await connect();
  const [one, other] = [await newPage(here), await newPage(here)];
  const [version] = await here.client.page.versions({ pageId: other.id });
  const input = { pageId: one.id, versionId: version!.id };
  await expect(here.client.page.version(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(here.client.page.restore(input)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("after 30 days the last Version of each day stays, and the single changes go", async () => {
  const here = await connect();
  await server.setClock(new Date(2026, 9, 5, 9));
  const page = await newPage(here);
  const window = await open(here, page.id);
  await type(here, window, page, "a");
  for (const [day, hour] of [
    [5, 11],
    [5, 23],
    [6, 1],
    [6, 8],
    [7, 9],
  ] as const) {
    await server.setClock(new Date(2026, 9, day, hour));
    await type(here, window, page, "bcdef"[window.text.length - 1]!);
  }
  const whole = [
    "10/7 9:00 | abcdef",
    "10/6 8:00 | abcde",
    "10/6 1:00 | abcd",
    "10/5 23:00 | abc",
    "10/5 11:00 | ab",
    "10/5 9:00 | a",
  ];
  await server.setClock(new Date(2026, 10, 4, 23));
  expect(await history(here, page.id)).toEqual(whole);
  expect(await here.client.page.changesSince({ pageId: page.id, version: 0 })).toHaveLength(6);

  await server.setClock(new Date(2026, 10, 5, 2));
  expect(await history(here, page.id)).toEqual([whole[0], whole[1], whole[2], whole[3]]);
  expect(await here.client.page.changesSince({ pageId: page.id, version: 0 })).toBeNull();
  expect(await here.client.page.changesSince({ pageId: page.id, version: 3 })).toHaveLength(3);

  // The newest always stays, and the Page goes on from it.
  await server.setClock(new Date(2027, 2, 1, 9));
  expect(await history(here, page.id)).toEqual([whole[0], whole[1], whole[3]]);
  expect(await here.client.page.changesSince({ pageId: page.id, version: 5 })).toBeNull();
  await type(here, window, page, "g");
  expect((await history(here, page.id))[0]).toBe("3/1 9:00 | abcdefg");
  window.retitle("Letters");
  await vi.waitFor(async () => expect((await said(here, page.id)).title).toBe("Letters"));
});
