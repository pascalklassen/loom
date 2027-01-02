// Claude's Create, Edit, Move and Delete, over the wire: the fake agent calls
// them as a model would, while the person has the same Pages open
// (docs/adr/0007-agents-see-one-project.md, docs/adr/0008-pages-live-in-looms-database.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type LoomToolName,
  pageTitle,
  pagesIn,
  type Page,
  type Session,
  type TrashEntry,
} from "@loom/contract";
import { pageSchema, readPage } from "@loom/pages";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { Device, PageWindow } from "../testing/page-window.ts";
import { picture } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line, lineOf, linkTo, styled, writtenPage, type Block } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
/** What to delete at the end. */
const folders: string[] = [];
const windows: PageWindow[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-write-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
});
afterAll(async () => {
  for (const window of windows) window.sync.close();
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** A Project with a repository of its own, so that it has chats. */
async function project(name: string): Promise<string> {
  const path = await makeRepo(name.toLowerCase());
  folders.push(dirname(path));
  return (await loom.client.project.add({ path, name })).id;
}

/** The first event of a live stream: what is there now. */
async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const pages = async () => now<Page[]>(await loom.client.page.list());
const pageOf = async (id: string) => (await pages()).find((page) => page.id === id);

/** The person's window on a Page. */
async function open(pageId: string): Promise<PageWindow> {
  const window = new PageWindow(loom, pageId);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  return window;
}
/** What a Page says, once it says it. */
const says = (window: PageWindow, text: string) =>
  vi.waitFor(() => expect(window.text).toBe(text), 5000);

/** The words of a call that worked. */
async function did(chat: AgentChat, ...call: Parameters<AgentChat["calls"]>) {
  const answered = await chat.calls(...call);
  expect(answered).toMatchObject({ isError: false });
  return answered;
}
/** A message that has the agent make these calls in one turn; `ask` stops it halfway. */
const turnOf = (...calls: (readonly [LoomToolName, unknown] | "ask")[]) =>
  calls
    .map((call) => (call === "ask" ? "shell ls" : `loom ${call[0]} ${JSON.stringify(call[1])}`))
    .join("\n");
/** Why a call was refused. */
async function refused(chat: AgentChat, ...call: Parameters<AgentChat["calls"]>) {
  const answered = await chat.calls(...call);
  expect(answered.isError).toBe(true);
  expect(answered.pages).toBeUndefined();
  return answered.text;
}

test("Claude makes a Page, and what it wrote as Markdown is blocks", async () => {
  const projectId = await project("Boat");
  const chat = await AgentChat.start(loom, projectId);
  const text =
    "What we decided.\n\n## Quay\n\n- East side\n- [x] Told the harbour\n\n1. Dig\n2. Sow";
  const made = await did(chat, "create", {
    pages: [{ title: "Landing", icon: "⚓", text }, { title: "Ropes" }],
  });
  const [landing, ropes] = made.pages!;
  expect(made.text).toContain(`/pages/${landing!.id}`);

  const top = pagesIn(await pages(), { projectId, workspaceId: null, parentId: null });
  expect(top.map(({ title, icon }) => [title, icon])).toEqual([
    ["Landing", "⚓"],
    ["Ropes", null],
  ]);
  const read = await did(chat, "read", { page: landing!.id });
  expect(read.text).toContain(
    "What we decided.\n\n## Quay\n\n- East side\n\n- [x] Told the harbour\n\n1. Dig\n2. Sow\n",
  );
  expect((await did(chat, "find", { words: "harbour" })).pages).toMatchObject([
    { id: landing!.id },
  ]);
  expect((await did(chat, "read", { page: ropes!.id })).text).toContain("(It has no text yet.)");
});

/** Waits until the server has a Page say this. */
const serverSays = (pageId: string, text: string) =>
  vi.waitFor(async () => expect((await open(pageId)).text).toBe(text), 5000);
const link = (page: Pick<Page, "id">) => `/pages/${page.id}`;

test("Edit changes the words it names, and the person's typing in the same paragraph stays", async () => {
  const projectId = await project("Kitchen");
  const page = await writtenPage(loom, { projectId }, "Soup", [
    "Onions first",
    "Simmer the broth for an hour with the lid on",
  ]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });

  // What the person types hangs on its way to the server.
  const window = await open(page.id);
  const arrives = Promise.withResolvers<void>();
  const { subscribe, changesSince, update } = loom.client.page;
  window.connection = {
    client: {
      page: {
        subscribe,
        changesSince,
        update,
        write: async (input: Parameters<typeof loom.client.page.write>[0]) => {
          await arrives.promise;
          return loom.client.page.write(input);
        },
      },
    },
  } as unknown as WsClient;
  window.putCaret("Onions first".length + 3 + "Simmer the broth".length);
  window.type(" gently");

  const edited = await did(chat, "edit", {
    edits: [
      { page: page.id, passages: [{ old: "an hour with the lid on", new: "two hours, lid on" }] },
    ],
  });
  expect(edited.pages).toMatchObject([{ id: page.id, change: { type: "edited" } }]);
  await says(window, "Onions first\nSimmer the broth gently for two hours, lid on");
  window.type(" and slowly");
  arrives.resolve();
  const other = await open(page.id);
  await says(other, "Onions first\nSimmer the broth gently and slowly for two hours, lid on");
  await says(window, other.text);
});

test("what Claude adds at the end stays apart from what the person types in the last line meanwhile", async () => {
  const projectId = await project("Larder");
  const page = await writtenPage(loom, { projectId }, "To buy", ["Flour", ""]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });
  const window = await open(page.id);
  window.putCaret(window.state.doc.content.size - 1);
  // It hears of the change before its own words are sent.
  window.line = "cut";
  window.type("Milk");
  const add = (words: string) =>
    did(chat, "edit", { edits: [{ page: page.id, passages: [{ new: words }] }] });
  await add("Sugar");
  await add("Yeast");
  window.line = "good";
  window.sync.typed();
  await serverSays(page.id, "Flour\nSugar\nYeast\nMilk");
  await vi.waitFor(() => expect(window.text).toBe("Flour\nSugar\nYeast\nMilk"));
});

const addedToEmpty = [
  ["a list", "- one\n- two", "one\ntwo"],
  ["a to-do", "- [ ] one", "one"],
  ["a quote", "> one", "one"],
  ["code", "```\none\n```", "one"],
  ["a table", "| one | two |\n| --- | --- |\n| 1 | 2 |", "one\ntwo\n1\n2"],
  ["a paragraph", "one", "one"],
] as const;
test("what the person types in an empty Page is kept, whatever Claude adds there meanwhile", async () => {
  const projectId = await project("Cellar");
  const chat = await AgentChat.start(loom, projectId);
  for (const [title, words, text] of addedToEmpty) {
    const page = await writtenPage(loom, { projectId }, title);
    await did(chat, "read", { page: page.id });
    const [window, other] = [await open(page.id), await open(page.id)];
    window.putCaret(1);
    window.line = "cut";
    window.type("Mi");
    await did(chat, "edit", { edits: [{ page: page.id, passages: [{ new: words }] }] });
    await vi.waitFor(() => expect(window.text).toContain(text));
    window.type("lk");
    window.line = "good";
    window.sync.typed();
    for (const each of [window, other]) await says(each, `${text}\nMilk`);
  }
});

test("Edit is refused when the passage was changed since the Session read it, and only then", async () => {
  const projectId = await project("Attic");
  const page = await writtenPage(loom, { projectId }, "Boxes", [
    "Blue box: letters",
    "Red box: lamps",
    "Red box: lamps",
  ]);
  const chat = await AgentChat.start(loom, projectId);
  const edit = (old: string, words: string) => ({
    edits: [{ page: page.id, passages: [{ old, new: words }] }],
  });

  expect(await refused(chat, "edit", edit("letters", "maps"))).toContain("Read this Page first");
  await did(chat, "read", { page: page.id });
  expect(await refused(chat, "edit", edit("Green box", "maps"))).toContain("didn't have these");
  expect(await refused(chat, "edit", edit("Red box", "Pink box"))).toContain("more than once");

  const window = await open(page.id);
  window.erase("letters");
  await serverSays(page.id, window.text);
  expect(await refused(chat, "edit", edit("Blue box: letters", "Blue box: maps"))).toContain(
    "changed since you read it",
  );
  await says(window, "Blue box: \nRed box: lamps\nRed box: lamps");

  // Another passage is as it was; and once read again, so is this one.
  await did(chat, "edit", edit("lamps\n\nRed box: lamps", "lamps\n\nGreen box: hats"));
  await did(chat, "read", { page: page.id });
  await did(chat, "edit", edit("Blue box: ", "Blue box: maps"));
  await says(window, "Blue box: maps\nRed box: lamps\nGreen box: hats");
  // It knows what it wrote.
  await did(chat, "edit", edit("maps", "atlases"));
  await did(chat, "edit", { edits: [{ page: page.id, passages: [{ new: "- [ ] Sort them" }] }] });
  await says(window, "Blue box: atlases\nRed box: lamps\nGreen box: hats\nSort them");
});

test("Claude leaves a locked Page as it is, but for what it holds as a row and where it is", async () => {
  const projectId = await project("Vault");
  const place = { projectId, workspaceId: null, parentId: null };
  const table = await loom.client.page.create({ ...place, title: "Deeds", database: true });
  const row = await loom.client.page.create({ ...place, parentId: table.id, title: "House" });
  const page = await writtenPage(loom, { projectId }, "Rules", ["No shoes inside"]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });
  await did(chat, "read", { page: row.id });
  for (const { id } of [page, row]) await loom.client.page.setLocked({ pageId: id, locked: true });

  expect((await did(chat, "read", { page: page.id })).text).toContain("The person locked it");
  const edits = [
    { passages: [{ old: "No shoes", new: "Shoes" }] },
    { title: "Hints" },
    { icon: "🔑" },
    { style: { font: "serif" } },
  ];
  for (const edit of edits) {
    expect(await refused(chat, "edit", { edits: [{ page: page.id, ...edit }] })).toContain(
      "“Rules” is locked",
    );
  }
  expect(await refused(chat, "delete", { pages: [page.id] })).toContain("is locked");
  // Not along with the Database either.
  expect(await refused(chat, "delete", { pages: [table.id] })).toContain("is locked");

  await did(chat, "move", { moves: [{ page: page.id, in: table.id }] });
  await loom.client.page.setLocked({ pageId: page.id, locked: false });
  await did(chat, "edit", {
    edits: [{ page: page.id, passages: [{ old: "No shoes", new: "Shoes" }] }],
  });
  await says(await open(page.id), "Shoes inside");
});

test("Claude writes sections and columns, and changes words in them while the person writes beside", async () => {
  const projectId = await project("Kitchen");
  const page = await writtenPage(loom, { projectId }, "Money", ["Top"]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });
  const text = [
    "<details>\n<summary>What is left</summary>",
    "Rent is paid.",
    "</details>",
    "<columns>\n<column>",
    "Income",
    "</column>\n<column>",
    "Costs",
    "</column>\n</columns>",
  ].join("\n\n");
  await did(chat, "edit", { edits: [{ page: page.id, passages: [{ new: text }] }] });
  const window = await open(page.id);
  await says(window, "Top\nWhat is left\nRent is paid.\nIncome\nCosts");
  expect((await did(chat, "read", { page: page.id })).text).toContain(text);

  window.putCaret(1);
  window.type("At the ");
  await did(chat, "edit", {
    edits: [{ page: page.id, passages: [{ old: "Costs", new: "Costs\n\n- Rent" }] }],
  });
  await says(window, "At the Top\nWhat is left\nRent is paid.\nIncome\nCosts\nRent");
  // A title alone is changed as that title.
  await did(chat, "edit", {
    edits: [{ page: page.id, passages: [{ old: "What is left", new: "Bills" }] }],
  });
  await says(window, "At the Top\nBills\nRent is paid.\nIncome\nCosts\nRent");
});

const fold = (title: string, words: string) =>
  `<details>\n<summary>${title}</summary>\n\n${words}\n\n</details>`;
test("folding sections become tabs by their tags alone, and a tag can't be left alone", async () => {
  const projectId = await project("Orchard");
  const page = await writtenPage(loom, { projectId }, "Trees", ["Top"]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });
  const edit = (...passages: { old?: string; new: string }[]) => ({
    edits: [{ page: page.id, passages }],
  });
  await did(chat, "edit", edit({ new: `${fold("Apples", "Prune")}\n\n${fold("Pears", "Pick")}` }));
  const window = await open(page.id);
  await says(window, "Top\nApples\nPrune\nPears\nPick");

  const first = {
    old: "<details>\n<summary>Apples</summary>",
    new: '<tabs>\n<tab title="Apples">',
  };
  const second = {
    old: "</details>\n\n<details>\n<summary>Pears</summary>",
    new: '</tab>\n<tab title="Pears">',
  };
  const alone = await refused(chat, "edit", edit(first));
  expect(alone).toContain("without the tag that belongs to it");
  expect(window.text).toBe("Top\nApples\nPrune\nPears\nPick");

  // The person writes in one of them, which no passage names.
  window.putCaret(window.state.doc.content.size - 2);
  window.type(" soon");
  await serverSays(page.id, "Top\nApples\nPrune\nPears\nPick soon");
  await did(chat, "read", { page: page.id });
  const last = { old: "Pick soon\n\n</details>", new: "Pick soon\n\n</tab>\n</tabs>" };
  await did(chat, "edit", edit(first, second, last));
  const tabs =
    '<tabs>\n<tab title="Apples">\n\nPrune\n\n</tab>\n<tab title="Pears">\n\nPick soon\n\n</tab>\n</tabs>';
  expect((await did(chat, "read", { page: page.id })).text).toContain(tabs);
  expect((await did(chat, "read", { page: page.id, under: "Pears" })).text).not.toContain("Prune");
});

test("a refused Edit says what others changed, and the next one needs no other read", async () => {
  const projectId = await project("Harbour");
  const page = await writtenPage(loom, { projectId }, "Boats", ["Blue skiff", "Red punt", "Raft"]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });
  const edit = (...all: [old: string, words: string][]) => ({
    edits: [{ page: page.id, passages: all.map(([old, words]) => ({ old, new: words })) }],
  });
  const window = await open(page.id);
  window.putCaret(1 + "Blue skiff".length);
  window.type(" for two");
  await serverSays(page.id, "Blue skiff for two\nRed punt\nRaft");

  const why = await refused(chat, "edit", edit(["Raft", "Canoe"], ["Blue skiff\n", "Skiff\n"]));
  expect(why).toContain("Passage 2: This passage was changed since you read it");
  expect(why).toContain("- Blue skiff\n+ Blue skiff for two\n  Red punt");
  // What the call would have done isn't among it.
  expect(why).not.toContain("Canoe");
  await did(chat, "edit", edit(["Blue skiff for two", "Skiff for two"], ["Raft", "Canoe"]));
  await says(window, "Skiff for two\nRed punt\nCanoe");

  expect(await refused(chat, "edit", edit(["Skiff for two people", "Skiff"]))).toMatch(
    /differ at " people".*\n<page-content-\w+>\nSkiff for two\n\nRed punt/,
  );
  expect(await refused(chat, "edit", edit(["Red punt", "Punt"], ["Red", "Green"]))).toContain(
    "until an earlier passage of this call changed them",
  );
});

test("Edit changes a title and an icon, but not a title that was changed since", async () => {
  const projectId = await project("Shed");
  const page = await writtenPage(loom, { projectId }, "Tools", ["A rake"]);
  const chat = await AgentChat.start(loom, projectId);
  // A look at the list is enough to know its title.
  await did(chat, "find");
  await did(chat, "edit", { edits: [{ page: page.id, title: "Garden\ntools ", icon: "🧤" }] });
  expect(await pageOf(page.id)).toMatchObject({ title: "Garden tools", icon: "🧤" });

  await loom.client.page.update({ pageId: page.id, client: "test", title: "All tools" });
  expect(
    await refused(chat, "edit", { edits: [{ page: page.id, icon: null, title: "Tools" }] }),
  ).toContain("title was changed");
  expect(await refused(chat, "edit", { edits: [{ page: page.id, icon: "tools" }] })).toContain(
    "one emoji",
  );
  // It hears of those that come close, by their names or what they are found by.
  for (const [icon, close] of [
    [":crow:", "raven"],
    [":birthday:", "cake"],
    [":wrench/beige:", "build"],
  ]) {
    const said = await refused(chat, "edit", { edits: [{ page: page.id, icon }] });
    expect(said).toMatch(new RegExp(`Close to what you gave: .*\\b${close}\\b`));
  }
  await did(chat, "edit", { edits: [{ page: page.id, icon: ":water_drop/blue:" }] });
  expect(await pageOf(page.id)).toMatchObject({ icon: ":water_drop/blue:" });
  // By a name of Lucide's it becomes the one that stands for it now; one without is none to pick.
  await did(chat, "edit", { edits: [{ page: page.id, icon: ":wrench:" }] });
  expect(await pageOf(page.id)).toMatchObject({ icon: ":build:" });
  expect(await refused(chat, "edit", { edits: [{ page: page.id, icon: ":ghost:" }] })).toContain(
    "one emoji",
  );
  await did(chat, "edit", { edits: [{ page: page.id, icon: "🧤" }] });
  expect(await refused(chat, "edit", { edits: [{ page: page.id }] })).toContain("what to change");
  expect(await pageOf(page.id)).toMatchObject({ title: "All tools", icon: "🧤" });
  await did(chat, "edit", { edits: [{ page: page.id, icon: null }] });
  expect(await pageOf(page.id)).toMatchObject({ title: "All tools", icon: null });
});

test("one call changes up to 50 Pages, all of them or none", async () => {
  const projectId = await project("Plots");
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", {
    pages: Array.from({ length: 50 }, (_, index) => ({ title: `Plot ${index}`, text: "Beans" })),
  });
  const plots = made.pages!;
  expect(plots).toHaveLength(50);
  const mine = async () => (await pages()).filter((page) => page.projectId === projectId);
  expect(
    pagesIn(await mine(), { projectId, workspaceId: null, parentId: null }).map(pageTitle),
  ).toEqual(plots.map(({ title }) => title));

  const before = await mine();
  const sow = plots.map(({ id }) => ({ page: id, passages: [{ old: "Beans", new: "Peas" }] }));
  // The last one of each call can't be done.
  sow[49]!.passages[0]!.old = "Kale";
  const [some, last] = [plots.slice(0, 2).map(link), "/pages/00000000-0000-4000-8000-000000000000"];
  for (const [tool, input] of [
    ["edit", { edits: sow }],
    ["create", { pages: [{ title: "One more" }, { title: "And more", in: last }] }],
    [
      "move",
      {
        moves: [
          { page: some[0], in: some[1] },
          { page: some[1], in: some[0] },
        ],
      },
    ],
    ["delete", { pages: [...some, last] }],
    ["edit", { edits: [...sow, sow[0]] }],
    ["create", { pages: Array.from({ length: 51 }, () => ({ title: "Too many" })) }],
  ] as const) {
    await refused(chat, tool, input);
    expect(await mine()).toEqual(before);
  }
  expect(await refused(chat, "edit", { edits: sow })).toContain(
    `Nothing was changed, in no Page. ${link(plots[49]!)}: `,
  );
  sow[49]!.passages[0]!.old = "Beans";
  expect((await did(chat, "edit", { edits: sow })).pages).toHaveLength(50);
  await says(await open(plots[49]!.id), "Peas");
}, 30_000);

test("Move puts Pages inside one, or beside one, in the order it gives", async () => {
  const projectId = await project("Shelves");
  const chat = await AgentChat.start(loom, projectId);
  const made = await did(chat, "create", {
    pages: ["Top", "One", "Two", "Three"].map((title) => ({ title })),
  });
  const [top, one, two, three] = made.pages!.map(link);
  const inside = async () =>
    pagesIn(await pages(), {
      projectId,
      workspaceId: null,
      parentId: made.pages![0]!.id,
    }).map(pageTitle);
  const moved = await did(chat, "move", {
    moves: [
      { page: one, in: top },
      { page: two, in: top },
    ],
  });
  expect(await inside()).toEqual(["One", "Two"]);
  expect(moved.pages![0]!.change).toEqual({
    type: "moved",
    from: "Shelves",
    to: "Shelves › Top",
  });
  await did(chat, "move", {
    moves: [
      { page: three, before: two },
      { page: one, after: two },
    ],
  });
  expect(await inside()).toEqual(["Three", "Two", "One"]);
  await did(chat, "move", { moves: [{ page: two, in: "project" }] });
  expect(await inside()).toEqual(["Three", "One"]);
  expect(await refused(chat, "move", { moves: [{ page: top, in: one }] })).toContain(
    "Nothing was changed",
  );
  expect(await refused(chat, "move", { moves: [{ page: one }] })).toContain("one of `in`");
});

test("Delete puts Pages into the Trash, from where the person restores them", async () => {
  const projectId = await project("Cupboard");
  const page = await writtenPage(loom, { projectId }, "Cups", ["Twelve"]);
  const inside = await writtenPage(loom, { projectId, parentId: page.id }, "Saucers");
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const gone = await did(chat, "delete", { pages: [page.id, inside.id] });
  expect(gone.pages!.map(({ change }) => change)).toEqual([
    { type: "deleted", along: 1 },
    { type: "deleted", along: 0 },
  ]);
  expect(await pageOf(page.id)).toBeUndefined();
  const trash = await now<TrashEntry[]>(await loom.client.trash.list());
  expect(trash.filter(({ id }) => [page.id, inside.id].includes(id))).toMatchObject([
    { id: page.id, by: { kind: "session", sessionId: chat.id } },
  ]);
  expect(await refused(chat, "delete", { pages: [page.id] })).toContain("sees no Page");
  await loom.client.trash.restore({ id: page.id });
  expect(await pageOf(inside.id)).toMatchObject({ parentId: page.id });
});

test("a Workspace's new Pages go into it, unless the call names another place", async () => {
  const projectId = await project("Fleet");
  const { client } = loom;
  const workspace = await client.workspace.create({ projectId, name: "New sails", text: "hello" });
  const other = await client.workspace.create({ projectId, name: "Old hull" });
  const chat = await AgentChat.inWorkspace(loom, workspace.id);
  const made = await did(chat, "create", {
    pages: [
      { title: "Here" },
      { title: "Here too", in: "Workspace" },
      { title: "In the Project", in: "project" },
      { title: "There", in: "old hull" },
      { title: "There too", in: `/workspaces/${other.id}` },
    ],
  });
  const places = await Promise.all(
    made.pages!.map(async ({ id }) => (await pageOf(id))?.workspaceId),
  );
  expect(places).toEqual([workspace.id, workspace.id, null, other.id, other.id]);
  const why = await refused(chat, "create", { pages: [{ title: "Lost", in: "Cellar" }] });
  expect(why).toContain("no such place");
  expect(why).toContain(`Old hull: /workspaces/${other.id}`);

  // A chat with no Workspace has only the Project.
  const plain = await AgentChat.start(loom, projectId);
  expect(await refused(plain, "create", { pages: [{ title: "Lost", in: "workspace" }] })).toContain(
    "no such place",
  );
  const [made2] = (await did(plain, "create", { pages: [{ title: "Plain" }] })).pages!;
  expect(await pageOf(made2!.id)).toMatchObject({ projectId, workspaceId: null });
}, 30_000);

/** A Page's history, newest first: whose each Version is, and what it says. */
async function history(pageId: string) {
  const versions = await loom.client.page.versions({ pageId });
  return Promise.all(
    versions.map(async ({ id, by, reason }) => {
      const { content } = await loom.client.page.version({ pageId, versionId: id });
      const doc = readPage(content.doc);
      const words = doc.textBetween(0, doc.content.size, "\n");
      return [by.kind, reason?.type, words].filter((each) => each !== undefined).join(" | ");
    }),
  );
}
const change = (page: Page, old: string, words: string) =>
  ["edit", { edits: [{ page: page.id, passages: [{ old, new: words }] }] }] as const;

test("a turn has one Version of a Page, whoever types in between, and names its chat", async () => {
  const projectId = await project("Orchard");
  const page = await writtenPage(loom, { projectId }, "Trees", ["Apple", "Pear"]);
  const chat = await AgentChat.start(loom, projectId);
  const read = ["read", { page: page.id }] as const;
  await chat.say(turnOf(read, change(page, "Apple", "Quince"), change(page, "Pear", "Plum")));
  expect(await history(page.id)).toEqual(["session | Quince\nPlum", "person | Apple\nPear"]);
  const [newest] = await loom.client.page.versions({ pageId: page.id });
  expect(newest!.by).toMatchObject({ kind: "session", sessionId: chat.id });

  // The person types while the turn goes on.
  const window = await open(page.id);
  const goOn = await chat.upToAsking(
    turnOf(change(page, "Quince", "Cherry"), "ask", change(page, "Plum", "Fig")),
  );
  await says(window, "Cherry\nPlum");
  window.putCaret(1 + "Cherry".length);
  window.type(" tree");
  await serverSays(page.id, "Cherry tree\nPlum");
  await goOn();
  expect(await history(page.id)).toEqual([
    "session | together | Cherry tree\nFig",
    "session | Quince\nPlum",
    "person | Apple\nPear",
  ]);

  // What they typed goes away again in the turn: it stays a Version, so that nothing is lost.
  const last = await chat.upToAsking(
    turnOf(change(page, "Fig", "Date"), "ask", read, change(page, "Date palm", "Elder")),
  );
  await says(window, "Cherry tree\nDate");
  window.putCaret(window.state.doc.content.size - 1);
  window.type(" palm");
  await serverSays(page.id, "Cherry tree\nDate palm");
  await last();
  expect((await history(page.id)).slice(0, 4)).toEqual([
    "session | Cherry tree\nElder",
    "person | Cherry tree\nDate palm",
    "session | Cherry tree\nDate",
    "session | together | Cherry tree\nFig",
  ]);
}, 30_000);

test("what the person typed during a turn stays in a Version, however late the turn takes it away", async () => {
  const projectId = await project("Hedge");
  const page = await writtenPage(loom, { projectId }, "Bushes", ["Box", "Yew", "Ivy"]);
  const chat = await AgentChat.start(loom, projectId);
  const read = ["read", { page: page.id }] as const;
  const changes = (...all: [old: string, words: string][]) => {
    const edits = all.map(([old, words]) => ({ page: page.id, passages: [{ old, new: words }] }));
    return ["edit", { edits }] as const;
  };
  const window = await open(page.id);
  /** The person writes at the end of the first line, while the turn waits. */
  const typeFirst = async (first: string, words: string, then: string) => {
    await says(window, then);
    window.putCaret(1 + first.length);
    window.type(words);
    await serverSays(page.id, then.replace(first, first + words));
  };

  // One call: its first edit is elsewhere, its second has their words in it.
  const once = await chat.upToAsking(
    turnOf(
      read,
      change(page, "Ivy", "Fern"),
      "ask",
      read,
      changes(["Fern", "Moss"], ["Box tree", "Oak"]),
    ),
  );
  await typeFirst("Box", " tree", "Box\nYew\nFern");
  await once();
  expect(await history(page.id)).toEqual([
    "session | Oak\nYew\nMoss",
    "session | together | Box tree\nYew\nMoss",
    "person | Box\nYew\nIvy",
  ]);

  // A later call, after they typed more: both are in the Version from before it.
  await chat.upToAsking(
    turnOf(
      change(page, "Moss", "Reed"),
      "ask",
      change(page, "Reed", "Rush"),
      "ask",
      read,
      change(page, "Oak wood", "Elm"),
    ),
  );
  await typeFirst("Oak", " wood", "Oak\nYew\nReed");
  const last = await chat.onToAsking();
  await says(window, "Oak wood\nYew\nRush");
  window.putCaret(window.state.doc.content.size - 1);
  window.type("es");
  await serverSays(page.id, "Oak wood\nYew\nRushes");
  await last();
  expect((await history(page.id)).slice(0, 3)).toEqual([
    "session | Elm\nYew\nRushes",
    "person | Oak wood\nYew\nRushes",
    "session | together | Oak wood\nYew\nRush",
  ]);
}, 30_000);

test("while a turn goes on, its Session says which Pages it writes on", async () => {
  const projectId = await project("Pond");
  const page = await writtenPage(loom, { projectId }, "Fish", ["Carp"]);
  const chat = await AgentChat.start(loom, projectId);
  const editing = async () =>
    (await now<Session[]>(await loom.client.session.list())).find(({ id }) => id === chat.id)!
      .editing;
  const only = await chat.upToAsking(turnOf(["read", { page: page.id }], "ask"));
  expect(await editing()).toBeUndefined();
  await only();
  const goOn = await chat.upToAsking(turnOf(change(page, "Carp", "Trout"), "ask"));
  expect(await editing()).toEqual([page.id]);
  await goOn();
  expect(await editing()).toBeUndefined();
});

test("Markdown a Page has no block for keeps its words, and lines that only look like it stay lines", async () => {
  const projectId = await project("Signs");
  const chat = await AgentChat.start(loom, projectId);
  const page = await writtenPage(loom, { projectId }, "Odd", ["# not a heading", "1. not a list"]);
  expect((await did(chat, "read", { page: page.id })).text).toContain(
    "\\# not a heading\n\n1\\. not a list",
  );
  await did(chat, ...change(page, "not a list", "still none"));
  await says(await open(page.id), "# not a heading\n1. still none");

  const text =
    "```ts\nconst a = 1;\n```\n\n| A | B |\n| - | - |\n| one | two |\n\nAn `odd_name` here";
  const [made] = (await did(chat, "create", { pages: [{ title: "Code", text }] })).pages!;
  const said = (await open(made!.id)).text;
  for (const words of ["const a = 1;", "one", "two", "odd_name"]) expect(said).toContain(words);
});

const quayId = "ab".repeat(32);
const anAttachment = `/attachments/${quayId}`;
/** An empty line inside an item of a list, as it is written there. */
const gap = "  ";
/** Every kind of block, look and link as Read shows it, each with "words" in it that a change can name. */
const everyKind = (
  page: string,
  database: string,
  template: string,
  others: string,
  customBlock: string,
) => `# Large words

Plain words, [linked words](https://example.com/seeds_\\(old\\)?a=1&b=2), more

Linking words to [Tide \\[1\\] \\*high\\*](${page}), **bold words [Tide \\[1\\] \\*high\\*](${page}) and on**, [Tide \\[1\\] \\*high\\*](${page})[Tide \\[1\\] \\*high\\*](${page})

Other words: ${others}, **bold ${others}**

Dated words: [5 Jan 2027](/dates/2027-01-05), **by [5 Jan 2027, 14:30](/dates/2027-01-05T14:30?remind=30m)**

*Italic words*, ~~struck words~~, ==marked words==, <words look="Key word">keyed words and **bold ones**</words>, \`code words * <b>\`, \`\`a \` tick\`\`, **bold *and italic words***, [**bold linked words**](https://example.com/)

Broken words<br>**in** two lines

Equated words $x_1^2$, **or $\`n\`$th of \\$5$**

$$
\\sum_{i=1}^n i
$$

## Middle words \\#

- Bullet words
  - Inner words
    ![inner.jpg](${anAttachment}/inner.jpg "1600×1200, small, 1240000 bytes")
    \`\`\`
    inner code
    \`\`\`

1. First words
2. Second words
   \`\`\`sh
   step words
     indented
   \`\`\`

- Counted words
${gap}
  3. Third words
  4. Fourth words
- Told words
  > Said words
${gap}
  > Answered words
${gap}
  > 🌱 Noted words

- [x] Done words
- [ ] Open words

> Quoted words
>
> in two lines
>
> - Listed words
>   1. Fifth words
> - Last words

---

> 🌧️ Called words
>
> 🌧️ in two lines
>
> - [x] Finished words
> - [ ] Waiting words

> 🌻
>
> - Sunny words

\`\`\`\`ts
const code = "words \\ & <br> | *";

\`\`\`
\`\`\`\`

| Heading words | Two |
| --- | --- |
| Cell words<br>in two lines [Tide \\[1\\] \\*high\\*](${page}) \`a \\| b\` | a \\| [b](https://example.com/) |
|  | &lt;br&gt; |

|  |  |
| --- | --- |
| Headless words | b |

| &nbsp; |  |
| --- | --- |
| Unheaded words | b |

>🎉 words, and still a quote

![Pictured words \\[in July\\]](${anAttachment}/IMG%20%281%29.jpg "3×4, medium, 1240000 bytes")

![IMG_4711.jpg](${anAttachment}/IMG_4711.jpg "1600×1200, full, 0 bytes")

[Seed order.pdf](${anAttachment}/Seed%20order.pdf "348211 bytes")

[example.com](https://example.com/map_%28old%29?at=52,13 "embed, high")

\`\`\`view
database: ${database}
layout: "board"
columnsFrom: "State"
folded: ["Done"]
match: "any"
filters: [{"property":"State","test":"not","part":"done"},{"property":"Spec","test":"this-page"}]
sorts: [{"property":"State","down":true}]
shown: ["State"]
widths: {"Title":300}
\`\`\`

\`\`\`new-row
database: ${database}
label: "New boat, in words"
asks: ["State","Title"]
template: "${template}"
\`\`\`

\`\`\`custom-block
block: ${customBlock}
\`\`\`

<details>
<summary>**Folded** words</summary>

Inside words

&nbsp;

- Item words

</details>

<styled look="Warning">

### Boxed words

- Kept words

</styled>

<synced id="5d0a3c1e-7b44-4f0e-9a51-2f6c8e1b7d90">

Shared words

- Same words

</synced>

<card>

Card words

</card>

<card color="green">

- Green words

</card>

<columns>
<column>

Left words

</column>
<column>

> 🌱 Central words

</column>
<column>

&nbsp;

</column>
</columns>

<tabs>
<tab title="Named words" icon="🌻">

Shown words

</tab>
<tab title="Other">

- Hidden words

</tab>
</tabs>

The address https://example.com/a\\_b alone`;

/** The blocks of a Page, as they are kept. */
const docOf = async (page: Pick<Page, "id">) =>
  ((await open(page.id)).state.doc.toJSON() as { content: Block[] }).content;

test("every kind of block goes through Read and back through Create and Edit as it is", async () => {
  const projectId = await project("Kinds");
  const chat = await AgentChat.start(loom, projectId);
  // Claude writes only an Attachment it has seen in a Page.
  const seen = await writtenPage(loom, { projectId }, "Photo", [picture(quayId, "inner.jpg")]);
  await did(chat, "read", { page: seen.id });
  const make = async (text: string) =>
    (await did(chat, "create", { pages: [{ title: "Kinds", text }] })).pages![0]!;
  /** What Read shows of its text, without its title and its place. */
  const shows = async (page: Pick<Page, "id">) => {
    const { text } = await did(chat, "read", { page: page.id });
    const whole = /\nIn Kinds\n\n(.*?)\n<\/page-content/s.exec(text)![1]!;
    // What its View shows comes after it.
    return whole.replace(/\n\n\(The View in the text, [^\n]*$/, "");
  };

  const properties = [
    { name: "State", type: "status" },
    { name: "Spec", type: "pages" },
  ];
  const [boats] = (
    await did(chat, "create", { pages: [{ title: "Boats", database: { properties } }] })
  ).pages!;
  const tide = await writtenPage(loom, { projectId }, "Tide [1] *high*");
  const work = await loom.client.workspace.create({ projectId, name: "Deep [1]\n*water*" });
  const file = `/projects/${projectId}/files/docs/a%20%28b%29.md`;
  const others = [
    `[Deep \\[1\\] \\*water\\*](/workspaces/${work.id})`,
    `[hello](/chats/${chat.id})`,
    `[docs/a (b).md](${file})`,
    `[docs/a (b).md:40–52](${file}#L40-L52)`,
  ].join(" and ");
  const sloop = await loom.client.page.create({
    projectId,
    workspaceId: null,
    parentId: boats!.id,
    title: "Sloop",
    template: true,
  });
  const [timer] = (
    await did(chat, "create", {
      pages: [{ title: "Timer", block: true, text: "```html\n<p>3 minutes</p>\n```" }],
    })
  ).pages!;
  const every = everyKind(link(tide), link(boats!), link(sloop), others, link(timer!));
  const page = await make(every);
  const blocks = await docOf(page);
  // A new kind belongs in here, or an agent may read it and not be able to write it.
  const kinds = JSON.stringify({ type: "doc", content: blocks });
  for (const kind of Object.keys({ ...pageSchema.nodes, ...pageSchema.marks })) {
    expect(kinds).toContain(`"type":"${kind}"`);
  }
  const shown = await shows(page);
  expect(shown).toBe(every);
  expect(await docOf(await make(shown))).toEqual(blocks);

  const added = await make("");
  await did(chat, "edit", { edits: [{ page: added.id, passages: [{ new: shown }] }] });
  // The empty line it had stays below, as someone may be typing there.
  expect(await docOf(added)).toEqual([...blocks, line("")]);

  // A change of some words in each of them changes nothing else.
  const passages = [...every.matchAll(/\S+ words/gi)].map(([old]) => ({
    old,
    new: old.replace("words", "signs"),
  }));
  expect(passages.length).toBeGreaterThan(15);
  await did(chat, "edit", { edits: [{ page: page.id, passages }] });
  const changed = every.replaceAll(/(\S+) words/gi, "$1 signs");
  expect(await shows(page)).toBe(changed);
  expect(await docOf(page)).toEqual(await docOf(await make(changed)));
});

const add = (id: string) => `Also [this](/pages/${id})`;

test("a link to a Page survives a change beside it, and a new one leads only to a Page the Session sees", async () => {
  const projectId = await project("Mooring");
  const elsewhere = await project("Island");
  const [mine, renamed, deleted] = await Promise.all(
    ["Buoys", "Chains", "Anchors"].map((title) => writtenPage(loom, { projectId }, title)),
  );
  const theirs = await writtenPage(loom, { projectId: elsewhere }, "Secret cove");
  const other = await writtenPage(loom, { projectId: elsewhere }, "Hidden bay");
  await loom.client.page.remove({ pageId: deleted!.id });
  const links = [mine!, renamed!, deleted!, theirs].map(({ id }) => linkTo(id));
  const page = await writtenPage(loom, { projectId }, "Plan", [
    lineOf(styled("See "), ...links, styled(" in May")),
    "Old quay",
  ]);
  const chat = await AgentChat.start(loom, projectId);
  const { text } = await did(chat, "read", { page: page.id });
  const [shown] = /See .* in May/.exec(text)!;
  expect(shown).toBe(
    `See [Buoys](${link(mine!)})[Chains](${link(renamed!)})[Deleted Page](${link(deleted!)})[Secret cove](${link(theirs)}) in May`,
  );
  const linksOf = async () => (await pageOf(page.id))!.linksTo;
  const before = await linksOf();
  expect(before).toHaveLength(4);

  // One is called otherwise since the Session read it, and it goes on with the words it read.
  await loom.client.page.update({ pageId: renamed!.id, client: "test", title: "Ropes" });
  await did(chat, ...change(page, shown!, shown!.replace("in May", "in June")));
  await did(chat, ...change(page, "in June", "in July"));
  expect(await linksOf()).toEqual(before);
  const [first] = await docOf(page);
  expect(first).toEqual(lineOf(styled("See "), ...links, styled(" in July")));

  // One of another Project is refused as one that isn't there, whatever way it is written.
  const nowhere = "00000000-0000-4000-8000-000000000000";
  const ways = (id: string): Parameters<AgentChat["calls"]>[] => [
    [...change(page, "Old quay", add(id))],
    ["edit", { edits: [{ page: page.id, passages: [{ new: add(id) }] }] }],
    ["create", { pages: [{ title: "New", text: add(id) }] }],
  ];
  for (const [index, way] of ways(other.id).entries()) {
    const why = (await refused(chat, ...way)).replaceAll(other.id, "<id>");
    expect(why).toContain("sees no Page at /pages/<id>");
    expect(why).toBe((await refused(chat, ...ways(nowhere)[index]!)).replaceAll(nowhere, "<id>"));
  }
  // Nor may a link the Session read here go into another Page.
  await refused(chat, "create", { pages: [{ title: "New", text: add(theirs.id) }] });
  expect(await linksOf()).toEqual(before);

  // Its own words for a link don't stay, and what it wrote counts as a link everywhere.
  const [made] = (
    await did(chat, "create", { pages: [{ title: "New", text: `**${add(mine!.id)}**` }] })
  ).pages!;
  expect((await pageOf(made!.id))!.linksTo).toEqual([mine!.id]);
  await did(chat, ...change(made as Page, add(mine!.id), `At last ${add(renamed!.id)}`));
  expect((await pageOf(made!.id))!.linksTo).toEqual([renamed!.id]);
  expect((await did(chat, "read", { page: made!.id })).text).toContain(
    `**At last Also [Ropes](${link(renamed!)})**`,
  );
  await did(chat, ...change(page, shown!.replace("in May", "in July"), "Gone"));
  expect(await linksOf()).toEqual([]);
});

test("what a window hasn't sent and what Claude writes meanwhile both stay, links too", async () => {
  const projectId = await project("Slipway");
  const winch = await writtenPage(loom, { projectId }, "Winch");
  const tar = await writtenPage(loom, { projectId }, "Tar");
  const page = await writtenPage(loom, { projectId }, "Launch", [
    lineOf(styled("Oil "), linkTo(winch.id), styled(" first")),
    "Then the boat",
  ]);
  const chat = await AgentChat.start(loom, projectId);
  await did(chat, "read", { page: page.id });

  // Nothing typed here arrives, and the window is reloaded before anything does.
  const device = new Device();
  const window = new PageWindow(loom, page.id, device);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  window.line = "cut";
  window.putCaret(1 + "Oil ".length);
  window.type("the ");
  window.link(tar.id);
  await did(chat, ...change(page, "first", `first, then [Tar](${link(tar)})`));
  await did(chat, ...change(page, "Then the boat", "Then the old boat"));
  await says(window, "Oil the  first, then \nThen the old boat");
  window.reload();
  const again = await open(page.id);
  expect(again.text).toBe("Oil  first, then \nThen the old boat");

  device.sendGone(loom, page.id);
  await says(again, "Oil the  first, then \nThen the old boat");
  expect(await docOf(page)).toEqual([
    lineOf(
      styled("Oil the "),
      linkTo(tar.id),
      linkTo(winch.id),
      styled(" first, then "),
      linkTo(tar.id),
    ),
    line("Then the old boat"),
  ]);
  expect((await pageOf(page.id))!.linksTo.toSorted()).toEqual([winch.id, tar.id].toSorted());
});

const to = (href: string) => ({ href });

test("a link Claude writes leads where a link in a Page may, and any other keeps its words", async () => {
  const projectId = await project("Ways");
  const chat = await AgentChat.start(loom, projectId);
  const linesOf = async (text: string) => {
    const [made] = (await did(chat, "create", { pages: [{ title: "Links", text }] })).pages!;
    const { doc } = (await open(made!.id)).state;
    return doc.children.map((block) =>
      block.children.map(({ text: words, marks }) => [words, ...marks.map(({ attrs }) => attrs)]),
    );
  };
  expect(
    await linesOf(
      [
        "[Site](https://EXAMPLE.com)",
        "[Mail](mailto:quay@example.com)",
        "<https://example.com/a>",
        "[Script](javascript:alert)",
        "[File](file:///etc/hosts)",
        "[Page](/pages/1)",
        "https://example.com",
      ].join("\n\n"),
    ),
  ).toEqual([
    [["Site", to("https://example.com/")]],
    [["Mail", to("mailto:quay@example.com")]],
    [["https://example.com/a", to("https://example.com/a")]],
    [["[Script](javascript:alert)"]],
    [["[File](file:///etc/hosts)"]],
    [["[Page](/pages/1)"]],
    [["https://example.com"]],
  ]);
});

test("a picture or a file Claude writes is one only as a whole line that Read gave, and else its words", async () => {
  const projectId = await project("Prints");
  const chat = await AgentChat.start(loom, projectId);
  const seen = await writtenPage(loom, { projectId }, "Quay", [picture(quayId, "quay.jpg")]);
  await did(chat, "read", { page: seen.id });
  const blocksOf = async (text: string) => {
    const [made] = (await did(chat, "create", { pages: [{ title: "Prints", text }] })).pages!;
    return (await open(made!.id)).state.doc.children.map(({ type, attrs, textContent }) =>
      attrs["name"] ? `${type.name}: ${attrs["name"]}` : textContent,
    );
  };
  const quay = `![Quay](${anAttachment}/quay.jpg "4×3, small, 9 bytes")`;
  expect(await blocksOf(`The quay:\n${quay}\nAt noon.`)).toEqual([
    "The quay:",
    "picture: quay.jpg",
    "At noon.",
  ]);
  // A quote holds lines and lists alone.
  expect(await blocksOf(`> ${quay}`)).toEqual(["Quayquay.jpg"]);
  for (const words of [
    `See ${quay}`,
    `![Quay](${anAttachment}/quay.jpg "4×0, small, 9 bytes")`,
    `![Quay](${anAttachment}/%E0%A4%A.jpg "4×3, small, 9 bytes")`,
    `[Plan](/attachments/12/plan.pdf "9 bytes")`,
  ]) {
    expect(await blocksOf(words)).toEqual([words]);
  }
  // One from the web is refused, and never fetched, whatever it says of itself.
  const web = '![Quay](https://example.com/quay.jpg "4×3, small, 9 bytes")';
  expect(await refused(chat, "create", { pages: [{ title: "Prints", text: web }] })).toContain(
    "can't come from a web address",
  );
});

const cell = (words: string, colspan: number): Block => ({
  type: "tableCell",
  attrs: { colspan, rowspan: 1 },
  content: [line(words)],
});
const row = (...content: Block[]): Block => ({ type: "tableRow", content });

test("Edit leaves a table with merged cells as it is, and what is around it can be changed", async () => {
  const projectId = await project("Beds");
  const chat = await AgentChat.start(loom, projectId);
  const page = await writtenPage(loom, { projectId }, "Plan", [
    "Beans north",
    { type: "table", content: [row(cell("All of it", 2)), row(cell("Peas", 1), cell("Kale", 1))] },
  ]);
  await did(chat, "read", { page: page.id });
  expect(await refused(chat, ...change(page, "Peas", "Leeks"))).toContain("merged cells");
  await did(chat, ...change(page, "Beans north", "Beans south"));
  await says(await open(page.id), "Beans south\nAll of it\nPeas\nKale");
});

test("after Loom restarts, a Page has to be read again before it is changed", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "loom-write-"));
  folders.push(dataDir);
  let own = await spawnServer(["--agent", "fake"], { dataDir });
  let here = await connectClient(own);
  const path = await makeRepo("harbour");
  folders.push(dirname(path));
  const { id: projectId } = await here.client.project.add({ path, name: "Harbour" });
  const page = await writtenPage(here, { projectId }, "Crane", ["Rusty"]);
  const { id } = await here.client.session.create({ projectId, text: "hello" });
  await did(await AgentChat.of(here, { id }), "read", { page: page.id });
  here.close();
  await own.stop();

  own = await spawnServer(["--agent", "fake"], { dataDir });
  here = await connectClient(own);
  const chat = await AgentChat.of(here, { id });
  expect(await refused(chat, ...change(page, "Rusty", "Oiled"))).toContain("Read this Page first");
  await did(chat, "read", { page: page.id });
  await did(chat, ...change(page, "Rusty", "Oiled"));
  here.close();
  await own.stop();
}, 30_000);
