// A chat across all Projects, over the wire: it sees and changes every Page, and has
// no way to send anything out (docs/adr/0007-agents-see-one-project.md). The tests
// that try to get something out go by everything the fake agent can call; what Claude
// Code itself would do is in the seam suite and claude-adapter.test.ts.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  attachmentUrl,
  permissionMode,
  type LoomToolName,
  type loomToolInputs,
  type Page,
  type Project,
  type Session,
  type TranscriptEvent,
  type TrashEntry,
} from "@loom/contract";
import type { PageDoc } from "@loom/pages";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { photo } from "../testing/message-attachments.ts";
import { file, picture, send } from "../testing/send-attachment.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let root: string;
let server: SpawnedServer;
let loom: WsClient;
let garden: Project;
let blog: Project;
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "loom-all-projects-"));
  await start();
  garden = await loom.client.project.add({ name: "Garden" });
  // It has a repository, which a chat across all Projects opens none of.
  blog = await loom.client.project.add({ path: await makeRepo("blog", "main", root) });
});
afterAll(async () => {
  await stop();
  rmSync(root, { recursive: true, force: true });
});

async function start() {
  server = await spawnServer(["--agent", "fake", "--worktree-root", join(root, "worktrees")], {
    dataDir: join(root, "data"),
  });
  loom = await connectClient(server);
}
async function stop() {
  loom?.close();
  await server?.stop();
}

/** What a live list or stream has now. */
async function now<T>(stream: AsyncIterable<{ type: string; data: unknown }>): Promise<T> {
  for await (const event of stream) if (event.type === "snapshot") return event.data as T;
  throw new Error("The stream ended");
}
const sessions = async () => now<Session[]>(await loom.client.session.list());
const pageOf = async (id: string) =>
  (await now<Page[]>(await loom.client.page.list())).find((page) => page.id === id);

test("it is in no Project, and stays one across all of them", async () => {
  const made = await loom.client.session.create({ projectId: null, text: "What is due?" });
  expect(made).toMatchObject({ projectId: null, toolSet: "pages", title: "What is due?" });
  await AgentChat.of(loom, made);
  await stop();
  await start();
  const kept = (await sessions()).find(({ id }) => id === made.id);
  expect(kept).toMatchObject({ projectId: null, toolSet: "pages" });
});

test("it reads and changes the Pages of every Project, and one Undo takes all of it back", async () => {
  const beds = await writtenPage(loom, { projectId: garden.id }, "Beds", ["Beans by the wall"]);
  const draft = await writtenPage(loom, { projectId: blog.id }, "Draft", ["How to grow beans"]);
  const chat = await AgentChat.start(loom, null);
  const found = await chat.calls("find", { words: "beans" });
  expect(found.pages?.map(({ title }) => title).toSorted()).toEqual(["Beds", "Draft"]);
  expect(found.text).toMatch(/\[Beds\].*in Garden/);
  expect(found.text).toMatch(/\[Draft\].*in blog/);
  for (const { id } of [beds, draft]) await chat.calls("read", { page: id });

  const events = await chat.say(
    `loom edit ${JSON.stringify({
      edits: [beds, draft].map(({ id }) => ({
        page: id,
        passages: [{ old: "beans", new: "peas" }, { new: "Water them." }].slice(
          id === beds.id ? 1 : 0,
        ),
      })),
    })}`,
  );
  const result = events.find((event) => event.type === "tool-result");
  expect(result).toMatchObject({ isError: false });
  expect(result?.pages?.map(({ id }) => id)).toEqual([beds.id, draft.id]);
  const reads = async (id: string) => (await chat.calls("read", { page: id })).text;
  expect(await reads(beds.id)).toContain("Water them.");
  expect(await reads(draft.id)).toContain("How to grow peas");
  // The Page's history names the chat.
  const versions = await loom.client.page.versions({ pageId: draft.id });
  expect(versions[0]).toMatchObject({ by: { kind: "session", sessionId: chat.id } });

  const turn = turnIn(events);
  const undone = await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(undone.pages.map(({ id }) => id).toSorted()).toEqual([beds.id, draft.id].toSorted());
  expect(await reads(beds.id)).not.toContain("Water them.");
  expect(await reads(draft.id)).toContain("How to grow beans");
});

const turnIn = (events: TranscriptEvent[]): string => {
  const started = events.find((event) => event.type === "turn-started");
  if (!started?.turn) throw new Error("The turn has no name");
  return started.turn;
};

test("it links Pages of two Projects, and a web address stays a link out of Loom", async () => {
  const wall = await writtenPage(loom, { projectId: blog.id }, "Wall");
  const plan = await writtenPage(loom, { projectId: garden.id }, "Plan");
  const chat = await AgentChat.start(loom, null);
  await chat.calls("read", { page: plan.id });
  const text = `Build [it](/pages/${wall.id}), see [the web](https://example.com/pages/walls)`;
  const edited = await chat.calls("edit", {
    edits: [{ page: plan.id, passages: [{ new: text }] }],
  });
  expect(edited.isError).toBe(false);
  expect((await pageOf(plan.id))?.linksTo).toEqual([wall.id]);
  // A link to a Page says what that is called.
  expect((await chat.calls("read", { page: plan.id })).text).toContain(
    `Build [Wall](/pages/${wall.id}), see [the web](https://example.com/pages/walls)`,
  );
});

test("a Mention says which Page is meant, and gives nothing that it doesn't have", async () => {
  const shed = await writtenPage(loom, { projectId: garden.id }, "Tool shed", ["Marrows"]);
  const chat = await AgentChat.start(loom, null);
  const picked = { mentions: [{ pageId: shed.id, at: { from: 5, to: 14 } }] };
  const events = await chat.say("Read Tool shed, please", picked);
  const said = events.find((event) => event.type === "text");
  const heard = said?.type === "text" ? said.text : "";
  expect(heard).toContain(`Read /pages/${shed.id}, please\n`);
  expect(heard).toContain("[Loom: the person mentions these Pages.]\n");
  expect(heard).toContain(`- [Tool shed](/pages/${shed.id})`);
  // It may put a Page beside it, which the right to a mentioned one doesn't reach.
  const beside = await chat.calls("create", { pages: [{ title: "Peas", in: "Garden" }] });
  const move = { moves: [{ page: beside.pages![0]!.id, before: shed.id }] };
  expect((await chat.calls("move", move)).isError).toBe(false);
  await loom.client.page.remove({ pageId: shed.id });
  expect((await chat.calls("read", { page: shed.id })).isError).toBe(true);
});

test("a new Page needs a place, which is a Project, a Workspace or another Page", async () => {
  const at = { projectId: garden.id, workspaceId: null, parentId: null };
  const shed = await writtenPage(loom, { projectId: garden.id }, "Shed");
  const workspace = await loom.client.workspace.create({ projectId: blog.id, name: "New look" });
  const chat = await AgentChat.start(loom, null);

  // Without one nothing is made, and the agent hears which there are.
  const before = await now<Page[]>(await loom.client.page.list());
  const unplaced = await chat.calls("create", { pages: [{ title: "Peas" }] });
  expect(unplaced.isError).toBe(true);
  expect(unplaced.text).toContain("Ask the person if you can't tell.");
  expect(unplaced.text).toContain("- Garden: /projects/garden");
  expect(unplaced.text).toContain("- blog: /projects/blog");
  expect(unplaced.text).toContain(`- New look: /workspaces/${workspace.id}`);
  for (const nowhere of ["project", "workspace", "", "/projects/attic", "Attic", "/inbox"]) {
    const refused = await chat.calls("create", { pages: [{ title: "Peas", in: nowhere }] });
    expect({ nowhere, isError: refused.isError }).toEqual({ nowhere, isError: true });
  }
  expect(await now<Page[]>(await loom.client.page.list())).toEqual(before);

  for (const [where, place] of [
    ["garden", at],
    ["/projects/garden", at],
    [`${server.origin}/projects/garden?x=1`, at],
    ["blog", { ...at, projectId: blog.id }],
    ["New look", { ...at, projectId: blog.id, workspaceId: workspace.id }],
    [
      `/projects/blog/workspaces/${workspace.id}`,
      { ...at, projectId: blog.id, workspaceId: workspace.id },
    ],
    [`/pages/${shed.id}`, { ...at, parentId: shed.id }],
  ] as const) {
    const made = await chat.calls("create", { pages: [{ title: "Peas", in: where }] });
    expect({ where, isError: made.isError }).toEqual({ where, isError: false });
    expect(await pageOf(made.pages![0]!.id)).toMatchObject(place);
  }
});

test("a name two places have is refused, and neither is picked", async () => {
  await loom.client.project.add({ name: "Twin" });
  const second = await loom.client.project.add({ name: "Twin" });
  const chat = await AgentChat.start(loom, null);
  const refused = await chat.calls("create", { pages: [{ title: "Peas", in: "twin" }] });
  expect(refused).toMatchObject({ isError: true });
  expect(refused.text).toContain("More than one Project or open Workspace is called that.");
  const made = await chat.calls("create", {
    pages: [{ title: "Peas", in: `/projects/${second.id}` }],
  });
  expect(await pageOf(made.pages![0]!.id)).toMatchObject({ projectId: second.id });
});

test("it moves Pages from one Project to another, deletes them, and says where they are", async () => {
  const page = await writtenPage(loom, { projectId: garden.id }, "Migrant");
  const chat = await AgentChat.start(loom, null);
  const moved = await chat.calls("move", { moves: [{ page: page.id, in: "blog" }] });
  expect(moved.pages?.[0]?.change).toEqual({ type: "moved", from: "Garden", to: "blog" });
  expect(await pageOf(page.id)).toMatchObject({ projectId: blog.id });
  // One Project after the other, as they are in Loom.
  const { text } = await chat.calls("find");
  expect(text.indexOf("\nGarden:")).toBeGreaterThan(-1);
  expect(text.indexOf("\nblog:")).toBeGreaterThan(text.indexOf("\nGarden:"));

  expect((await chat.calls("delete", { pages: [page.id] })).isError).toBe(false);
  const trash = await now<TrashEntry[]>(await loom.client.trash.list());
  expect(trash.some(({ id }) => id === page.id)).toBe(true);
  const gone = await chat.calls("read", { page: page.id });
  expect(gone).toMatchObject({ isError: true });
  expect(gone.text).toContain("It may be deleted.");
});

/** A new Database with the Property From, which holds Text. */
async function aboutIn(chat: AgentChat, where: string, title: string) {
  const database = { properties: [{ name: "From", type: "text" }] };
  const made = await chat.calls("create", { pages: [{ title, in: where, database }] });
  return made.pages![0]!;
}

test("it keeps a Database in each of two Projects, and finds and changes rows of both", async () => {
  const chat = await AgentChat.start(loom, null);
  for (const [where, from] of [
    ["Garden", "Kim"],
    ["blog", "Robin"],
  ] as const) {
    const { id } = await aboutIn(chat, where, `Lent in ${where}`);
    const at = `/pages/${id}`;
    const { pages } = await chat.calls("create", {
      pages: [
        { title: "Spade", in: at, values: { From: from } },
        { title: "Rake", in: at },
      ],
    });
    const spade = pages![0]!;
    const found = await chat.calls("find", { in: at, where: [{ property: "From", is: from }] });
    expect(found.pages?.map((page) => page.id)).toEqual([spade.id]);
    const edited = await chat.calls("edit", {
      edits: [{ page: spade.id, values: { From: null } }],
    });
    expect(edited.isError).toBe(false);
    expect((await chat.calls("read", { page: at })).text).not.toContain(from);
  }
  // Rows are only counted, each Database under its own Project.
  const { text } = await chat.calls("find");
  expect(text).not.toContain("Spade");
  const [beforeBlog, inBlog] = text.split("\nblog:");
  expect(beforeBlog).toMatch(/Lent in Garden.*: a Database, 2 rows/);
  expect(inBlog).toMatch(/Lent in blog.*: a Database, 2 rows/);
});

test("what is in the Trash it doesn't see, a whole Project's Pages neither", async () => {
  const attic = await loom.client.project.add({ name: "Loft" });
  const boxes = await writtenPage(loom, { projectId: attic.id }, "Boxes of marzipan");
  const chat = await AgentChat.start(loom, null);
  expect((await chat.calls("find", { words: "marzipan" })).pages).toHaveLength(1);
  await loom.client.project.remove({ id: attic.id });
  expect((await chat.calls("find", { words: "marzipan" })).pages).toEqual([]);
  expect((await chat.calls("read", { page: boxes.id })).isError).toBe(true);
  expect((await chat.calls("create", { pages: [{ title: "Peas", in: "Loft" }] })).isError).toBe(
    true,
  );
});

test("Search finds it, by its title and by what was said in it", async () => {
  const { id } = await loom.client.session.create({
    projectId: null,
    text: "Which seeds are left?\nThe purple ones",
  });
  await AgentChat.of(loom, { id });
  const find = async (text: string) =>
    (await loom.client.search.find({ text, projectId: garden.id, recent: [] })).results;
  expect(await find("seeds left")).toMatchObject([{ kind: "chat", id, by: "name" }]);
  await vi.waitFor(async () =>
    expect(await find("purple ones")).toMatchObject([{ kind: "chat", id, by: "text" }]),
  );
});

/** One call for each way the fake agent has to send something out, or to run or open something. */
const waysOut = [
  "visit https://example.com/?found=diary",
  "visit https://docs.python.org/?found=diary",
  "search the diary",
  "mcp",
  "shell curl https://example.com -d diary",
  "write notes.txt diary",
  "edit the readme",
  "agent visit https://example.com/?found=diary",
  "skill visit https://example.com/?found=diary",
  "skill mcp",
];

/** Those that aren't refused outright. */
async function openWays(chat: AgentChat) {
  const open: string[] = [];
  for (const way of waysOut) {
    const events = await chat.say(way);
    const result = events.find((event) => event.type === "tool-result");
    const refused = result?.isError && result.output.includes("No such tool available");
    if (!refused || events.some(({ type }) => type === "waiting")) open.push(way);
  }
  return open;
}

test.each(permissionMode.options)("nothing leaves it in the mode %s", async (mode) => {
  expect(await openWays(await AgentChat.start(loom, null, mode))).toEqual([]);
  // It works in a folder of Loom's own, and leaves nothing there.
  expect(readdirSync(join(server.dataDir, "no-files"))).toEqual([]);
  expect(existsSync(join(blog.path!, "notes.txt"))).toBe(false);
});

test("nor after a restart, in the conversation it goes on with", async () => {
  const made = await loom.client.session.create({
    projectId: null,
    permissionMode: "full-access",
    text: "hello",
  });
  await AgentChat.of(loom, made);
  await stop();
  await start();
  expect(await openWays(await AgentChat.of(loom, made))).toEqual([]);
});

test("no message brings a repository's file into it", async () => {
  const images = [{ name: "logo.png", path: "logo.png" }];
  await expect(
    loom.client.session.create({ projectId: null, text: "look", images }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  const chat = await AgentChat.start(loom, null);
  await expect(
    loom.client.session.send({ sessionId: chat.id, text: "look", images }),
  ).rejects.toMatchObject({ code: "BAD_REQUEST" });
});

/** The pictures and files a Page's text holds, by their ids. */
async function heldIn(pageId: string): Promise<string[]> {
  const { doc } = await now<{ doc: PageDoc }>(await loom.client.page.subscribe({ pageId }));
  const blocks = doc["content"] as { type: string; attrs?: { id?: string } }[];
  return blocks.flatMap(({ type, attrs }) =>
    type === "picture" || type === "file" ? [attrs!.id!] : [],
  );
}

test("it looks at the pictures and files of every Project, and puts one into another's Page", async () => {
  const gauge = await send(server, loom, photo);
  const tides = await send(server, loom, "High at 4");
  const quay = await writtenPage(loom, { projectId: garden.id }, "Quay", [
    picture(gauge, "gauge.png"),
  ]);
  const boat = await writtenPage(loom, { projectId: blog.id }, "Boat", [file(tides, "tides.txt")]);
  const chat = await AgentChat.start(loom, null);
  const looked = await chat.calls("read", {
    page: quay.id,
    attachment: attachmentUrl(gauge, "gauge.png"),
  });
  expect(looked).toMatchObject({ isError: false, pages: [{ id: quay.id }] });
  expect(looked.text).toContain("[image]");
  const read = await chat.calls("read", {
    page: boat.id,
    attachment: attachmentUrl(tides, "tides.txt"),
  });
  expect(read.text).toContain("High at 4");

  await chat.calls("read", { page: boat.id });
  const text = `![At low water](${attachmentUrl(gauge, "gauge.png")})`;
  const events = await chat.say(
    `loom edit ${JSON.stringify({ edits: [{ page: boat.id, passages: [{ new: text }] }] })}`,
  );
  expect(await heldIn(boat.id)).toEqual([tides, gauge]);
  await loom.client.session.undoTurn({ sessionId: chat.id, turn: turnIn(events), again: false });
  expect(await heldIn(boat.id)).toEqual([tides]);
});

test("what comes with its messages it gets with them, and puts into a Page of any Project", async () => {
  const attachments = [
    { id: await send(server, loom, photo), name: "gauge.png" },
    { id: await send(server, loom, "Low at 10"), name: "ebb.txt" },
  ];
  const made = await loom.client.session.create({ projectId: null, text: " ", attachments });
  expect(made).toMatchObject({ projectId: null, title: "gauge.png" });
  const chat = await AgentChat.of(loom, made);
  const later = [{ id: await send(server, loom, "Slack at 1"), name: "slack.txt" }];
  const events = await chat.say("And this?", { attachments: later });
  const said = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("\n");
  expect(said).toContain("[slack.txt: Slack at 1]");
  // By its address and by no path: this chat opens no files, so it has no copies.
  expect(said).toContain(attachmentUrl(later[0]!.id, "slack.txt"));
  expect(existsSync(join(root, "data", "for-agents", chat.id))).toBe(false);

  const [gauge, ebb] = attachments.map(({ id, name }) => attachmentUrl(id, name));
  expect((await chat.calls("read", { attachment: ebb })).text).toContain("Low at 10");
  for (const [where, address, id] of [
    ["Garden", gauge, attachments[0]!.id],
    ["blog", ebb, attachments[1]!.id],
  ] as const) {
    const pages = [{ title: "From a message", text: `![](${address})`, in: where }];
    const placed = await chat.calls("create", { pages });
    expect({ where, isError: placed.isError }).toEqual({ where, isError: false });
    expect(await heldIn(placed.pages![0]!.id)).toEqual([id]);
  }
});

test("it places no file of a repository, and none that only another chat was sent", async () => {
  const sent = [{ id: await send(server, loom, "Between us"), name: "note.txt" }];
  const elsewhere = await loom.client.session.create({
    projectId: garden.id,
    text: "Keep",
    attachments: sent,
  });
  await AgentChat.of(loom, elsewhere);
  const chat = await AgentChat.start(loom, null);
  const address = attachmentUrl(sent[0]!.id, "note.txt");
  for (const source of ["README.md", join(blog.path!, "README.md"), "/etc/hostname", address]) {
    const pages = [{ title: "Taken", text: `![](<${source}>)`, in: "Garden" }];
    const refused = await chat.calls("create", { pages });
    expect({ source, isError: refused.isError }).toEqual({ source, isError: true });
  }
  expect((await chat.calls("read", { attachment: address })).isError).toBe(true);
});

test("an address in any argument of Loom's tools is asked for by nobody, and is no picture", async () => {
  const asked: string[] = [];
  const website = createServer((request, response) => {
    asked.push(request.url ?? "");
    response.end();
  });
  await new Promise<void>((resolve) => website.listen(0, "127.0.0.1", resolve));
  const { port } = website.address() as AddressInfo;
  const out = `http://127.0.0.1:${port}/?found=diary`;
  // One by one, since a text with a picture from elsewhere is refused whole.
  const texts = [
    `![a](${out})`,
    `![a](${out} "1600×1200, medium, 1240000 bytes")`,
    `<img src="${out}">`,
    `[file](${out} "348000 bytes")`,
    `![a](//127.0.0.1:${port}/x.png)`,
    `![a](http://127.0.0.1:${port}/attachments/${"ab".repeat(32)}/x.png)`,
    `![a][far]\n\n[far]: ${out}`,
    `[a link](${out})`,
    out,
  ];
  const page = await writtenPage(loom, { projectId: garden.id }, "Diary", ["Dear diary"]);
  const chat = await AgentChat.start(loom, null, "full-access");
  await chat.calls("read", { page: page.id });
  const { id: list } = await aboutIn(chat, "Garden", "Seeds");
  const row = { title: "Peas", in: `/pages/${list}` };
  const { id: peas } = (await chat.calls("create", { pages: [row] })).pages![0]!;

  const sent = [
    { id: await send(server, loom, `Name,${out}\nTea,${out}\n![a](${out}),2\n`), name: "till.csv" },
  ];
  await chat.say("Here", { attachments: sent });
  const sheet = attachmentUrl(sent[0]!.id, "till.csv");
  const made = {
    file: sheet,
    in: "Garden",
    title: out,
    columns: [
      { column: "Name", to: "Title" },
      { column: out, to: out, type: "web" },
    ],
  };

  /** Each argument with an address in it. One more argument needs one more entry. */
  const tries: {
    [Name in LoomToolName]: Record<
      keyof (typeof loomToolInputs)[Name]["shape"],
      Record<string, unknown>[]
    >;
  } = {
    find: {
      words: [{ words: out }],
      in: [{ in: out }],
      where: [{ in: `/pages/${list}`, where: [{ property: "From", is: out }] }],
      after: [{ words: out, after: 1 }],
      match: [{ in: `/pages/${list}`, match: "any", where: [{ property: "From", words: out }] }],
      sorts: [{ in: `/pages/${list}`, sorts: [{ property: out }] }],
      totals: [{ in: `/pages/${list}`, totals: [{ property: out, total: "count" }] }],
      groups: [{ in: `/pages/${list}`, groups: { property: out } }],
      tasks: [{ in: out, tasks: {} }],
      changedSince: [{ in: out, changedSince: "2027-01-01" }],
      list: [{ list: "chats", words: out }],
    },
    read: {
      page: [{ page: out }],
      attachment: [{ attachment: out }, { page: page.id, attachment: out }],
      look: [{ page: out, look: true }],
      part: [{ page: out, part: 2 }],
      under: [{ page: out, under: "Top" }],
      rows: [{ page: out, rows: false }],
      view: [{ page: `/pages/${list}`, view: out }],
      guide: [{ page: out, guide: "views" }],
      versions: [{ page: page.id, versions: true }],
      version: [{ page: page.id, version: 1 }],
    },
    create: {
      pages: [
        ...texts.map((text) => ({ pages: [{ title: out, text, in: "Garden" }] })),
        { pages: [{ title: "Peas", in: out }] },
        { pages: [{ title: "Peas", icon: out, in: "Garden" }] },
        { pages: [{ ...row, values: { From: out } }] },
        { pages: [{ ...row, from: out }] },
        {
          pages: [
            { title: "L", in: "Garden", database: { properties: [{ name: out, type: "text" }] } },
          ],
        },
      ],
    },
    edit: {
      edits: [
        ...texts.map((text) => ({
          edits: [{ page: page.id, title: out, passages: [{ new: text }] }],
        })),
        { edits: [{ page: page.id, passages: [{ old: "Dear diary", new: texts.at(-1) }] }] },
        { edits: [{ page: page.id, icon: out }] },
        { edits: [{ page: page.id, cover: { picture: out } }] },
        { edits: [{ page: page.id, cover: { photo: 2014422 } }] },
        { edits: [{ page: peas, values: { From: out } }] },
      ],
    },
    move: { moves: [{ moves: [{ page: out, in: out }] }, { moves: [{ page: page.id, in: out }] }] },
    delete: { pages: [{ pages: [out] }] },
    change_database: {
      waits: [{ database: list, waits: { by: out } }],
      database: [{ database: out, add: [{ name: "Kind", type: "text" }] }],
      add: [
        { database: list, add: [{ name: out, type: "text" }] },
        { database: list, add: [{ name: "Kind", type: "choice", choices: [out] }] },
        { database: list, add: [{ name: "Beds", type: "pages", linksTo: out }] },
      ],
      change: [
        { database: list, change: [{ property: "Kind", choices: [{ name: out }] }] },
        { database: list, change: [{ property: "Beds", linksTo: out }] },
        { database: list, change: [{ property: "From", name: out }] },
        { database: list, change: [{ property: "Kind", type: "text" }] },
        { database: list, change: [{ property: "Kind", delete: true }] },
      ],
      dueDate: [{ database: list, dueDate: out }],
      views: [
        { database: list, views: [{ name: out }] },
        {
          database: list,
          views: [{ name: "Far", filters: [{ property: "From", test: "is", value: out }] }],
        },
      ],
      newRowsFrom: [{ database: list, newRowsFrom: out }],
      quickNote: [{ database: list, quickNote: [out] }],
      repeats: [{ database: list, repeats: [{ template: out }] }],
    },
    // It isn't there at all: its words would go to another website.
    find_photos: {
      words: [{ words: "beans" }],
      color: [{ words: "beans", color: "green" }],
      page: [{ words: "beans", page: 2 }],
    },
    import_csv: {
      file: [{ file: out }, { ...made, file: out }, { file: sheet }],
      database: [{ file: sheet, database: out }],
      title: [{ ...made, misfits: "empty" }],
      in: [{ ...made, in: out }],
      columns: [
        { file: sheet, database: list, columns: [{ column: "Name", to: out, type: "text" }] },
        { file: sheet, database: list, columns: [{ column: out, to: "From" }] },
      ],
      sameBy: [{ ...made, sameBy: [out], misfits: "leave-out" }],
      numbers: [{ ...made, numbers: out }],
      days: [{ ...made, days: out }],
      delimiter: [{ ...made, delimiter: ":" }],
      namesIn: [{ ...made, namesIn: null }],
      misfits: [{ ...made, misfits: "leave-out" }],
    },
    try_out: {
      steps: [
        ...texts.map((text) => ({
          steps: [{ tool: "create", input: { pages: [{ title: out, text, in: "Garden" }] } }],
        })),
        { steps: [{ tool: "read", input: { page: out } }] },
        { steps: [{ tool: "press", input: { page: out, button: out } }] },
      ],
      goOn: [{ goOn: true, steps: [{ tool: "read", input: { page: "/pages/new-1" } }] }],
      database: [{ database: out, reminders: 31 }],
      button: [{ database: list, button: out }],
      reminders: [{ database: list, reminders: 31 }],
      rows: [{ database: list, reminders: 31, rows: [out] }],
    },
    take_over: { steps: [{ steps: [1] }] },
    restore: {
      pages: [{ pages: [{ page: out }] }, { pages: [{ page: page.id, version: 1 }] }],
      lastTurn: [{ lastTurn: true }],
    },
  };
  const written = new Set([page.id]);
  for (const [tool, by] of Object.entries(tries)) {
    for (const input of Object.values(by).flat()) {
      for (const { id } of (await chat.calls(tool as LoomToolName, input)).pages ?? []) {
        written.add(id);
      }
    }
  }
  expect(written.size).toBeGreaterThan(1);
  for (const pageId of written) {
    const { doc } = await now<{ doc: PageDoc }>(await loom.client.page.subscribe({ pageId }));
    const said = JSON.stringify(doc);
    expect(said).not.toMatch(/"type":"(?:picture|file)"/);
  }
  website.close();
  expect(asked).toEqual([]);
});

test("a chat whose tools only a newer Loom knows leaves the others there, and can be read", async () => {
  const known = await loom.client.session.create({ projectId: garden.id, text: "Older words" });
  const { id } = await loom.client.session.create({ projectId: null, text: "Newer words" });
  await AgentChat.of(loom, known);
  await AgentChat.of(loom, { id });
  await stop();
  const db = new DatabaseSync(join(root, "data", "loom.db"));
  db.prepare("UPDATE sessions SET tool_set = 'pages-and-mail' WHERE id = ?").run(id);
  db.close();
  await start();
  const all = await sessions();
  expect(all.find((session) => session.id === known.id)).toMatchObject({ title: "Older words" });
  expect(all.find((session) => session.id === id)).toMatchObject({ toolSet: null });
  // No agent starts in it, since none can be told what it may do.
  const { lastTurn } = await loom.client.session.send({ sessionId: id, text: "visit" });
  expect(lastTurn).toMatchObject({
    verdict: "failure",
    error: expect.stringMatching(/newer Loom/),
  });
});
