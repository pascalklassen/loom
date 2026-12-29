// Undo of what a turn changed in Pages, over the wire: the fake agent changes
// them, the person writes in between, and what is taken back is Claude's alone
// (docs/adr/0008-pages-live-in-looms-database.md). What becomes of a text is
// told in more detail in packages/pages/src/taken-back.test.ts.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  insideOf,
  pagesIn,
  type LoomToolName,
  type Page,
  type PagePlace,
  type TranscriptEvent,
  type TrashEntry,
  type UndonePage,
} from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkOf, linkTo, styled, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
/** What to delete at the end. */
const folders: string[] = [];
const windows: PageWindow[] = [];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  for (const window of windows) window.sync.close();
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A Project with a repository of its own, so that it has chats, and one in it. */
async function chatIn(name: string, on = loom): Promise<{ projectId: string; chat: AgentChat }> {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  const { id: projectId } = await on.client.project.add({ path, name });
  return { projectId, chat: await AgentChat.start(on, projectId) };
}

/** The first event of a live stream: what is there now. */
async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async (on = loom) => now<Page[]>(await on.client.page.list());
const pageOf = async (id: string) => (await pages()).find((page) => page.id === id);
const inTrash = async () =>
  (await now<TrashEntry[]>(await loom.client.trash.list())).map(({ id }) => id);
const titlesIn = async (place: PagePlace) =>
  pagesIn(await pages(), place).map(({ title }) => title);

/** The person's window on a Page. */
async function open(pageId: string, on = loom): Promise<PageWindow> {
  const window = new PageWindow(on, pageId);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}
/** What a window says, once it says it. */
const says = (window: PageWindow, text: string) =>
  vi.waitFor(() => expect(window.text).toBe(text), 5000);
/** Waits until the server has a Page say this. */
const serverSays = (pageId: string, text: string, on = loom) =>
  vi.waitFor(async () => expect((await open(pageId, on)).text).toBe(text), 5000);

type Call = readonly [LoomToolName, unknown];
const read = (page: Pick<Page, "id">): Call => ["read", { page: page.id }];
const change = (page: Pick<Page, "id">, old: string | undefined, words: string): Call => [
  "edit",
  { edits: [{ page: page.id, passages: [{ ...(old === undefined ? {} : { old }), new: words }] }] },
];

/** A turn in which the agent makes these calls. Answers with its name, and the Pages it was about. */
async function turnOf(chat: AgentChat, ...calls: Call[]) {
  const text = calls.map(([tool, input]) => `loom ${tool} ${JSON.stringify(input)}`).join("\n");
  const events = await chat.say(text);
  const results = events.filter((event) => event.type === "tool-result");
  expect(results.filter(({ isError }) => isError)).toEqual([]);
  return { turn: nameOf(events), ids: results.flatMap(({ pages: about }) => about ?? []) };
}
function nameOf(events: readonly TranscriptEvent[]): string {
  const started = events.find((event) => event.type === "turn-started");
  if (!started?.turn) throw new Error("The turn has no name");
  return started.turn;
}

/** Undo of a turn, or of some of its Pages; and Redo. */
const take =
  (again: boolean, on: () => WsClient = () => loom) =>
  async (chat: AgentChat, turn: string, ...about: Pick<Page, "id">[]): Promise<UndonePage[]> => {
    const pageIds = about.map(({ id }) => id);
    const { pages: undone } = await on().client.session.undoTurn({
      sessionId: chat.id,
      turn,
      again,
      ...(pageIds.length > 0 ? { pageIds } : {}),
    });
    return undone;
  };
const [undo, redo] = [take(false), take(true)];

test("links to Pages go back too, and are named in what is left", async () => {
  const { projectId, chat } = await chatIn("Chart");
  const [winch, tar] = [
    await writtenPage(loom, { projectId }, "Winch"),
    await writtenPage(loom, { projectId }, "Tar"),
  ];
  const page = await writtenPage(loom, { projectId }, "Launch", [
    lineOf(styled("Oil "), linkTo(winch.id), styled(" first.")),
    "Then the boat.",
  ]);
  const { turn } = await turnOf(
    chat,
    read(page),
    change(page, `[Winch](/pages/${winch.id})`, "it"),
    change(page, "Then the boat", `Then [Tar](/pages/${tar.id}) and wax on the boat`),
  );
  expect((await pageOf(page.id))!.linksTo).toEqual([tar.id]);
  // The person writes in the second of them, which then stays as it is.
  const window = await open(page.id);
  await says(window, "Oil it first.\nThen  and wax on the boat.");
  window.erase("wax");
  await serverSays(page.id, window.text);

  const [undone] = await undo(chat, turn);
  expect(undone!.left).toEqual([{ what: "text", words: "Then Tar and on the boat." }]);
  await says(window, "Oil  first.\nThen  and  on the boat.");
  expect((await pageOf(page.id))!.linksTo.toSorted()).toEqual([winch.id, tar.id].toSorted());
});

test("a link to a Workspace, a chat or a file goes and comes back as it was", async () => {
  const { projectId, chat } = await chatIn("Rigging");
  const file = { kind: "file", projectId, path: "src/mast.ts" } as const;
  const [toChat, toLines] = [
    linkOf({ kind: "chat", id: chat.id }),
    linkOf({ ...file, lines: { from: 4, to: 9 } }),
  ];
  // What the lines said is kept with the link, and Claude's Markdown has none of it.
  toLines.attrs = { ...toLines.attrs, words: "raise(mast)" };
  const page = await writtenPage(loom, { projectId }, "Sails", [
    lineOf(styled("See "), toChat, styled(" and "), toLines, styled(".")),
  ]);
  const { turn } = await turnOf(chat, read(page), change(page, "See ", "Look at "));
  const window = await open(page.id);
  const lines = () => window.state.doc.toJSON() as unknown;
  const said = (words: string) => ({
    type: "doc",
    content: [lineOf(styled(words), toChat, styled(" and "), toLines, styled("."))],
  });
  expect(lines()).toMatchObject(said("Look at "));
  await undo(chat, turn);
  await vi.waitFor(() => expect(lines()).toMatchObject(said("See ")));

  const { turn: second } = await turnOf(
    chat,
    read(page),
    change(page, `[hello](/chats/${chat.id})`, `[it](/projects/${projectId}/files/src/mast.ts)`),
  );
  await vi.waitFor(() => expect(window.linkTargets[0]).toEqual({ ...file, lines: null }));
  await undo(chat, second);
  await vi.waitFor(() => expect(lines()).toMatchObject(said("See ")));
});

test("Undo takes back a turn's text, titles, icons and moves, and Redo does them again", async () => {
  const { projectId, chat } = await chatIn("Boat");
  const place = { projectId, workspaceId: null, parentId: null };
  const quay = await writtenPage(loom, place, "Quay", ["East side", "Told the harbour"]);
  const crane = await writtenPage(loom, place, "Crane", ["Rusty"]);
  const window = await open(quay.id);
  const { turn } = await turnOf(
    chat,
    read(quay),
    change(quay, "East side", "West side"),
    ["edit", { edits: [{ page: quay.id, title: "The quay", icon: "⚓" }] }],
    ["move", { moves: [{ page: quay.id, in: crane.id }] }],
    change(quay, "West", "North"),
  );
  await says(window, "North side\nTold the harbour");

  expect(await undo(chat, turn)).toEqual([{ id: quay.id, title: "Quay", undone: true, left: [] }]);
  await says(window, "East side\nTold the harbour");
  expect(await pageOf(quay.id)).toMatchObject({ title: "Quay", icon: null, parentId: null });
  expect(await titlesIn(place)).toEqual(["Crane", "Quay"]);
  // It is undone already.
  expect(await undo(chat, turn)).toEqual([]);

  expect(await redo(chat, turn)).toMatchObject([{ undone: false, left: [] }]);
  await says(window, "North side\nTold the harbour");
  expect(await pageOf(quay.id)).toMatchObject({
    title: "The quay",
    icon: "⚓",
    parentId: crane.id,
  });
  expect(await undo(chat, turn)).toMatchObject([{ undone: true, left: [] }]);
  await says(window, "East side\nTold the harbour");
  expect(await titlesIn(place)).toEqual(["Crane", "Quay"]);
});

test("the person's typing, a second turn, and an Undo of the first", async () => {
  const { projectId, chat } = await chatIn("Kitchen");
  const page = await writtenPage(loom, { projectId }, "Soup", [
    "Onions first",
    "Simmer the broth for an hour with the lid on",
    "Serve with bread",
  ]);
  const window = await open(page.id);
  const first = await turnOf(
    chat,
    read(page),
    change(page, "Onions first", "Leeks first"),
    change(page, "an hour with the lid on", "two hours, lid on"),
    change(page, undefined, "Keeps for a week."),
  );
  await says(
    window,
    "Leeks first\nSimmer the broth for two hours, lid on\nServe with bread\nKeeps for a week.",
  );
  window.putCaret(1 + "Leeks first".length + 2 + "Simmer the broth".length);
  window.type(" gently");
  window.erase("two");
  window.putCaret(1 + "Leeks first".length + 2 + "Simmer the broth gently for ".length);
  window.type("three");
  const second = await turnOf(
    chat,
    read(page),
    change(page, "Serve with bread", "Serve with rye bread"),
    change(page, "a week", "a month"),
  );
  const before =
    "Leeks first\nSimmer the broth gently for three hours, lid on\nServe with rye bread\nKeeps for a month.";
  await says(window, before);
  await serverSays(page.id, before);
  // What the person hasn't sent yet as the Undo comes stays too.
  window.putCaret(1);
  window.type("First: ");
  expect(await undo(chat, first.turn)).toEqual([
    {
      id: page.id,
      title: "Soup",
      undone: true,
      left: [
        { what: "text", words: "Simmer the broth gently for three hours, lid on" },
        { what: "text", words: "Keeps for a month." },
      ],
    },
  ]);
  const after =
    "First: Onions first\nSimmer the broth gently for three hours, lid on\nServe with rye bread\nKeeps for a month.";
  await says(window, after);
  await serverSays(page.id, after);

  // The second turn's own Undo is as good as before.
  expect(await undo(chat, second.turn)).toMatchObject([{ left: [] }]);
  await says(
    window,
    "First: Onions first\nSimmer the broth gently for three hours, lid on\nServe with bread\nKeeps for a week.",
  );
});

test("two turns undone from the last one leave nothing of either", async () => {
  const { projectId, chat } = await chatIn("Orchard");
  const page = await writtenPage(loom, { projectId }, "Trees", ["Apple"]);
  const first = await turnOf(
    chat,
    read(page),
    change(page, "Apple", "Quince"),
    ["edit", { edits: [{ page: page.id, title: "Old trees" }] }],
    ["create", { pages: [{ title: "Hedge", text: "Hawthorn" }] }],
  );
  const hedge = first.ids.at(-1)!;
  const second = await turnOf(
    chat,
    change(page, "Quince", "Cherry"),
    change(hedge, "Hawthorn", "Yew"),
    ["edit", { edits: [{ page: page.id, title: "Young trees" }] }],
  );
  await undo(chat, second.turn);
  expect((await undo(chat, first.turn)).map(({ left }) => left)).toEqual([[], []]);
  await serverSays(page.id, "Apple");
  expect(await pageOf(page.id)).toMatchObject({ title: "Trees" });
  expect(await pageOf(hedge.id)).toBeUndefined();
});

test("a title, an icon or a place the person changed since stays, and is named", async () => {
  const { projectId, chat } = await chatIn("Attic");
  const box = await writtenPage(loom, { projectId }, "Box");
  const shelf = await writtenPage(loom, { projectId }, "Shelf");
  const lamp = await writtenPage(loom, { projectId }, "Lamp");
  const { turn } = await turnOf(
    chat,
    ["find", {}],
    ["edit", { edits: [{ page: lamp.id, title: "Lamps", icon: "💡" }] }],
    ["move", { moves: [{ page: lamp.id, in: box.id }] }],
  );
  await loom.client.page.update({ pageId: lamp.id, client: "test", title: "All lamps" });
  await loom.client.page.move({
    pageId: lamp.id,
    to: { in: insideOf(shelf) },
  });
  expect(await undo(chat, turn)).toMatchObject([
    { id: lamp.id, left: [{ what: "title" }, { what: "place" }] },
  ]);
  expect(await pageOf(lamp.id)).toMatchObject({
    title: "All lamps",
    icon: null,
    parentId: shelf.id,
  });
});

test("a Page Claude made goes to the Trash, and Redo brings it back", async () => {
  const { chat } = await chatIn("Shed");
  const made = await turnOf(chat, [
    "create",
    { pages: [{ title: "Tools", text: "A rake" }, { title: "Seeds" }] },
  ]);
  const [tools, seeds] = made.ids as [Page, Page];
  const { turn, ids } = await turnOf(
    chat,
    ["create", { pages: [{ title: "Plan", text: "Dig\n\nSow" }] }],
    ["move", { moves: [{ page: seeds.id, in: tools.id }] }],
  );
  const plan = ids[0]!;
  // One inside it, by the same turn's hand, goes with it and comes back with it.
  expect(await undo(chat, turn)).toMatchObject([
    { id: plan.id, undone: true, left: [] },
    { id: seeds.id, undone: true, left: [] },
  ]);
  expect(await pageOf(plan.id)).toBeUndefined();
  expect(await inTrash()).toContain(plan.id);
  expect(await pageOf(seeds.id)).toMatchObject({ parentId: null });
  await redo(chat, turn);
  expect(await pageOf(plan.id)).toMatchObject({ title: "Plan" });
  expect(await inTrash()).not.toContain(plan.id);
  await serverSays(plan.id, "Dig\nSow");
  expect(await pageOf(seeds.id)).toMatchObject({ parentId: tools.id });
});

test("a Page Claude made stays once the person has written in it, or put a Page into it", async () => {
  const { projectId, chat } = await chatIn("Garden");
  const { turn, ids } = await turnOf(chat, [
    "create",
    { pages: ["Beds", "Paths", "Ponds"].map((title) => ({ title, text: `${title} here` })) },
  ]);
  const [beds, paths, ponds] = ids as [Page, Page, Page];
  const window = await open(beds.id);
  window.putCaret(1);
  window.type("My ");
  await serverSays(beds.id, "My Beds here");
  const stone = await writtenPage(
    loom,
    insideOf({ ...paths, ...(await pageOf(paths.id))! }),
    "Stone",
  );
  const undone = await undo(chat, turn);
  expect(Object.fromEntries(undone.map(({ title, left }) => [title, left]))).toEqual({
    Beds: [{ what: "page" }],
    Paths: [{ what: "holds" }],
    Ponds: [],
  });
  expect(await pageOf(ponds.id)).toBeUndefined();
  const there = (await pages()).filter((page) => page.projectId === projectId);
  expect(there.map(({ title }) => title).toSorted()).toEqual(["Beds", "Paths", "Stone"]);
  expect(await pageOf(stone.id)).toMatchObject({ parentId: paths.id });

  // Typed and taken out again, nothing of the person's is in it.
  window.erase("My ");
  await serverSays(beds.id, "Beds here");
  await redo(chat, turn);
  expect(await undo(chat, turn, beds)).toMatchObject([{ id: beds.id, left: [] }]);
  expect(await pageOf(beds.id)).toBeUndefined();
});

test("a Page Claude deleted comes back as it was, and Redo deletes it again", async () => {
  const { projectId, chat } = await chatIn("Cupboard");
  const cups = await writtenPage(loom, { projectId }, "Cups", ["Twelve"]);
  const saucers = await writtenPage(loom, insideOf(cups), "Saucers", ["Ten"]);
  const { turn } = await turnOf(
    chat,
    read(saucers),
    change(saucers, "Ten", "Nine"),
    ["move", { moves: [{ page: saucers.id, in: "project" }] }],
    ["delete", { pages: [cups.id] }],
  );
  expect(await pageOf(cups.id)).toBeUndefined();
  expect((await undo(chat, turn)).map(({ left }) => left)).toEqual([[], []]);
  expect(await pageOf(cups.id)).toMatchObject({ title: "Cups" });
  expect(await pageOf(saucers.id)).toMatchObject({ parentId: cups.id });
  await serverSays(saucers.id, "Ten");

  await redo(chat, turn);
  expect(await pageOf(cups.id)).toBeUndefined();
  await serverSays(saucers.id, "Nine");
  await undo(chat, turn);
  // Now the person writes in it, so it isn't deleted again.
  const window = await open(cups.id);
  window.putCaret(1);
  window.type("Still ");
  await serverSays(cups.id, "Still Twelve");
  const again = await redo(chat, turn);
  expect(again.find(({ id }) => id === cups.id)).toMatchObject({ left: [{ what: "page" }] });
  expect(await pageOf(cups.id)).toMatchObject({ title: "Cups" });
});

test("a Page the person made a Database keeps no text, and the rest of the turn is undone", async () => {
  const { projectId, chat } = await chatIn("Slip");
  const jobs = await writtenPage(loom, { projectId }, "Jobs", ["Scrape the hull"]);
  const quay = await writtenPage(loom, { projectId }, "Quay", ["East side"]);
  const { turn } = await turnOf(
    chat,
    read(jobs),
    read(quay),
    change(jobs, "Scrape the hull", ""),
    ["edit", { edits: [{ page: jobs.id, title: "Work" }] }],
    change(quay, "East side", "West side"),
  );
  await loom.client.database.make({ pageId: jobs.id });

  const undone = await undo(chat, turn);
  expect(undone).toMatchObject([
    { id: jobs.id, undone: true, left: [{ what: "text", words: "" }] },
    { id: quay.id, undone: true, left: [] },
  ]);
  expect(await pageOf(jobs.id)).toMatchObject({ title: "Jobs", database: true });
  await serverSays(quay.id, "East side");

  expect(await redo(chat, turn)).toMatchObject([{ left: [] }, { left: [] }]);
  expect(await pageOf(jobs.id)).toMatchObject({ title: "Work", database: true });
  await serverSays(quay.id, "West side");
});

test("one Page of a turn is undone alone; what is in the Trash meanwhile is left there", async () => {
  const { projectId, chat } = await chatIn("Harbour");
  const [one, two, three] = [
    await writtenPage(loom, { projectId }, "One", ["Apple"]),
    await writtenPage(loom, { projectId }, "Two", ["Apple"]),
    await writtenPage(loom, { projectId }, "Three", ["Apple"]),
  ];
  const { turn } = await turnOf(
    chat,
    ...[one, two, three].flatMap((page) => [read(page), change(page, "Apple", "Pear")]),
  );
  expect(await undo(chat, turn, two)).toMatchObject([{ id: two.id, undone: true }]);
  await serverSays(one.id, "Pear");
  await serverSays(two.id, "Apple");
  await loom.client.page.remove({ pageId: three.id });
  expect(await undo(chat, turn)).toMatchObject([
    { id: one.id, left: [] },
    { id: three.id, left: [{ what: "trash" }] },
  ]);
  await serverSays(one.id, "Apple");
  expect(await inTrash()).toContain(three.id);
});

test("an undone turn is in the Page's history and in the chat", async () => {
  const { projectId, chat } = await chatIn("Library");
  const page = await writtenPage(loom, { projectId }, "Shelves", ["Oak"]);
  const { turn } = await turnOf(chat, read(page), change(page, "Oak", "Pine"), [
    "edit",
    { edits: [{ page: page.id, title: "Shelf" }] },
  ]);
  const undone = await undo(chat, turn);
  const again = await redo(chat, turn);
  const versions = await loom.client.page.versions({ pageId: page.id });
  expect(versions.map(({ by, reason }) => [by.kind, reason])).toEqual([
    ["person", { type: "undid", sessionId: chat.id, again: true }],
    ["person", { type: "undid", sessionId: chat.id, again: false }],
    ["session", null],
    ["person", null],
  ]);
  const events = await chat.say("hello");
  expect(events.filter(({ type }) => type === "turn-undone")).toEqual([
    { type: "turn-undone", turn, pages: undone },
    { type: "turn-undone", turn, pages: again },
  ]);
});

test("after an Undo, Claude has to read the Page again before it changes it", async () => {
  const { projectId, chat } = await chatIn("Pantry");
  const page = await writtenPage(loom, { projectId }, "Jars", ["Plums", "Figs"]);
  const { turn } = await turnOf(chat, read(page), change(page, "Plums", "Cherries"));
  await undo(chat, turn);
  const figs = change(page, "Figs", "Dates")[1] as Record<string, unknown>;
  expect(await chat.calls("edit", figs)).toMatchObject({
    isError: true,
    text: expect.stringContaining("Read this Page first") as string,
  });
  await turnOf(chat, read(page), change(page, "Figs", "Dates"));
  await serverSays(page.id, "Plums\nDates");
});

test("a turn is undone only from its own chat, and not while it goes on", async () => {
  const { projectId, chat } = await chatIn("Cellar");
  const page = await writtenPage(loom, { projectId }, "Wine", ["Red"]);
  const { turn } = await turnOf(chat, read(page), change(page, "Red", "White"));
  const other = await AgentChat.start(loom, projectId);
  await expect(undo(other, turn)).rejects.toMatchObject({ code: "NOT_FOUND" });
  const goOn = await chat.upToAsking(
    `loom edit ${JSON.stringify(change(page, "White", "Rosé")[1])}\nshell ls`,
  );
  const running = await loom.client.session.subscribe({ sessionId: chat.id });
  let name: string | undefined;
  for await (const event of running) {
    const entries = event.type === "snapshot" ? event.data.entries : [];
    name = nameOf(entries.map((entry) => entry.event).toReversed());
    break;
  }
  await expect(undo(chat, name!)).rejects.toMatchObject({ code: "CONFLICT" });
  // An earlier one can be.
  expect(await undo(chat, turn)).toMatchObject([{ left: [{ what: "text", words: "Rosé" }] }]);
  await goOn();
  await undo(chat, name!);
  await serverSays(page.id, "White");
});

/** So many days after the turn. */
const day = (count: number) => new Date(2026, 10, 1 + count, 12);
test("it works for 30 days, after a restart too, and not a day longer", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-undo-"));
  folders.push(dataDir);
  let own = await spawnServer(["--agent", "fake"], { dataDir, clock: day(0) });
  let here = await connectClient(own);
  const { projectId, chat } = await chatIn("Mill", here);
  const page = await writtenPage(here, { projectId }, "Wheel", ["Oak"]);
  const other = await writtenPage(here, { projectId }, "Stone", ["Old"]);
  const first = await turnOf(chat, read(page), change(page, "Oak", "Elm"));
  const gone = await turnOf(chat, ["delete", { pages: [other.id] }]);
  await own.setClock(day(20));
  await turnOf(chat, read(page), change(page, undefined, "Turns slowly"));
  here.close();
  await own.stop();

  own = await spawnServer(["--agent", "fake"], { dataDir, clock: day(30) });
  here = await connectClient(own);
  const at = (again: boolean) => take(again, () => here);
  expect(await at(false)(chat, first.turn)).toMatchObject([{ undone: true, left: [] }]);
  await serverSays(page.id, "Oak\nTurns slowly", here);
  await at(false)(chat, gone.turn);
  here.close();
  await own.stop();

  own = await spawnServer(["--agent", "fake"], { dataDir, clock: day(30) });
  here = await connectClient(own);
  await at(true)(chat, first.turn);
  await serverSays(page.id, "Elm\nTurns slowly", here);
  await own.setClock(day(31));
  for (const { turn } of [first, gone]) {
    for (const again of [true, false]) {
      await expect(at(again)(chat, turn)).rejects.toMatchObject({ code: "CONFLICT" });
    }
  }
  here.close();
  await own.stop();
}, 60_000);
