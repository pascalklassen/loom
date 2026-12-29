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
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { line, type Block, writtenPage } from "../testing/written-page.ts";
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
  const passages = (...all: [old: string, words: string][]) => {
    const edit = { page: page.id, passages: all.map(([old, words]) => ({ old, new: words })) };
    return ["edit", { edits: [edit] }] as const;
  };
  const window = await open(page.id);
  /** The person writes at the end of the first line, while the turn waits. */
  const typeFirst = async (first: string, words: string, then: string) => {
    await says(window, then);
    window.putCaret(1 + first.length);
    window.type(words);
    await serverSays(page.id, then.replace(first, first + words));
  };

  // One call: its first passage is elsewhere, its second has their words in it.
  const once = await chat.upToAsking(
    turnOf(
      read,
      change(page, "Ivy", "Fern"),
      "ask",
      read,
      passages(["Fern", "Moss"], ["Box tree", "Oak"]),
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

/** Every kind of block and link as Read shows it, each with "words" in it that a change can name. */
const anAttachment = `/attachments/${"ab".repeat(32)}`;
const everyKind = `# Large words

Plain words, [linked words](https://example.com/seeds_\\(old\\)?a=1&b=2), more

## Middle words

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

- [x] Done words
- [ ] Open words

> Quoted words
>
> in two lines

---

> 🌧️ Called words
>
> 🌧️ in two lines

\`\`\`\`ts
const code = "words \\ & <br> | *";

\`\`\`
\`\`\`\`

| Heading words | Two |
| --- | --- |
| Cell words<br>in two lines | a \\| [b](https://example.com/) |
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

The address https://example.com/a\\_b alone`;

/** The blocks of a Page, as they are kept. */
const docOf = async (page: Pick<Page, "id">) =>
  ((await open(page.id)).state.doc.toJSON() as { content: Block[] }).content;

test("every kind of block goes through Read and back through Create and Edit as it is", async () => {
  const projectId = await project("Kinds");
  const chat = await AgentChat.start(loom, projectId);
  const make = async (text: string) =>
    (await did(chat, "create", { pages: [{ title: "Kinds", text }] })).pages![0]!;
  /** What Read shows of its text, without its title and its place. */
  const shows = async (page: Pick<Page, "id">) => {
    const { text } = await did(chat, "read", { page: page.id });
    return /\nIn Kinds\n\n(.*)\n<\/page-content/s.exec(text)![1]!;
  };

  const page = await make(everyKind);
  const blocks = await docOf(page);
  // A new kind belongs in here, or an agent may read it and not be able to write it.
  const kinds = JSON.stringify({ type: "doc", content: blocks });
  for (const kind of Object.keys({ ...pageSchema.nodes, ...pageSchema.marks })) {
    expect(kinds).toContain(`"type":"${kind}"`);
  }
  const shown = await shows(page);
  expect(shown).toBe(everyKind);
  expect(await docOf(await make(shown))).toEqual(blocks);

  const added = await make("");
  await did(chat, "edit", { edits: [{ page: added.id, passages: [{ new: shown }] }] });
  expect(await docOf(added)).toEqual(blocks);

  // A change of some words in each of them changes nothing else.
  const passages = [...everyKind.matchAll(/\S+ words/gi)].map(([old]) => ({
    old,
    new: old.replace("words", "signs"),
  }));
  expect(passages.length).toBeGreaterThan(15);
  await did(chat, "edit", { edits: [{ page: page.id, passages }] });
  const changed = everyKind.replaceAll(/(\S+) words/gi, "$1 signs");
  expect(await shows(page)).toBe(changed);
  expect(await docOf(page)).toEqual(await docOf(await make(changed)));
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
  // A quote holds lines alone.
  expect(await blocksOf(`> ${quay}`)).toEqual(["Quayquay.jpg"]);
  for (const words of [
    `See ${quay}`,
    `![Quay](${anAttachment}/quay.jpg)`,
    `![Quay](${anAttachment}/quay.jpg "4×0, small, 9 bytes")`,
    `![Quay](${anAttachment}/%E0%A4%A.jpg "4×3, small, 9 bytes")`,
    '![Quay](https://example.com/quay.jpg "4×3, small, 9 bytes")',
    `[Plan](/attachments/12/plan.pdf "9 bytes")`,
  ]) {
    expect(await blocksOf(words)).toEqual([words]);
  }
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
