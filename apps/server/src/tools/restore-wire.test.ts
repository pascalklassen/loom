// Claude brings back what was, over the wire: a Page it deleted, a Page as one of its
// Versions says, and what it changed the time before. Each is undone like any other change
// of its turn; what the person deleted or changed since stays theirs
// (docs/adr/0008-pages-live-in-looms-database.md).

import type { LoomToolName, Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { PageWindow } from "../testing/page-window.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
const windows: PageWindow[] = [];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  for (const window of windows) window.sync.close();
  loom?.close();
  await server?.stop();
});

type Call = [LoomToolName, unknown];

async function pages(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}
const isThere = async ({ id }: { id: string }) => (await pages()).some((page) => page.id === id);

/** A Project with a chat in it that may change all of its Pages. */
async function yard(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const does = async (tool: LoomToolName, input: object) => {
    const answer = await chat.calls(tool, input as Record<string, unknown>);
    expect({ text: answer.text, isError: answer.isError }).toMatchObject({ isError: false });
    return answer;
  };
  const refused = async (tool: LoomToolName, input: object) => {
    const answer = await chat.calls(tool, input as Record<string, unknown>);
    expect(answer).toMatchObject({ isError: true });
    return answer.text;
  };
  return {
    projectId,
    chat,
    does,
    refused,
    write: (title: string, lines: string[] = [], parentId: string | null = null) =>
      writtenPage(loom, { projectId, workspaceId: null, parentId }, title, lines),
    take: (turn: string, again: boolean) =>
      loom.client.session.undoTurn({ sessionId: chat.id, turn, again }),
  };
}

const edit = ({ id }: { id: string }, old: string, words: string): Call => [
  "edit",
  { edits: [{ page: id, passages: [{ old, new: words }] }] },
];
const read = ({ id }: { id: string }): Call => ["read", { page: id }];

/** The person adds words to a Page. */
async function typed({ id }: { id: string }, words: string) {
  const window = new PageWindow(loom, id);
  windows.push(window);
  await vi.waitFor(() => expect(window.isOpen).toBe(true));
  window.type(words);
  await vi.waitFor(async () => {
    const other = new PageWindow(loom, id);
    windows.push(other);
    await vi.waitFor(() => expect(other.isOpen).toBe(true));
    expect(other.text).toContain(words);
  });
}

test("a Page it deleted comes back with what was in it, and the turn's Undo deletes it again", async () => {
  const { chat, does, write, take } = await yard("Oars");
  const shed = await write("Shed", ["Four oars"]);
  const shelf = await write("Shelf", ["Varnish"], shed.id);
  await does("delete", { pages: [shed.id] });
  const trash = await does("find", { list: "trash" });
  expect(trash.text).toMatch(/\[Shed\]\(\/pages\/.+\), with 1 Page in it, deleted .+ by you/);
  expect((await does("find", { list: "trash", words: "anchor" })).text).toContain("nothing");

  const { turn } = await turnOf(chat, ["restore", { pages: [{ page: shed.id }] }]);
  expect([await isThere(shed), await isThere(shelf)]).toEqual([true, true]);
  expect((await pages()).find(({ id }) => id === shelf.id)?.parentId).toBe(shed.id);

  await take(turn, false);
  expect([await isThere(shed), await isThere(shelf)]).toEqual([false, false]);
  await take(turn, true);
  expect([await isThere(shed), await isThere(shelf)]).toEqual([true, true]);
  // Once more, with what it says as it was.
  expect((await does("read", { page: shed.id })).text).toContain("Four oars");
});

test("one that the person wrote in since stays when the turn is undone", async () => {
  const { chat, does, write, take } = await yard("Keel");
  const keel = await write("Keel", ["Oak"]);
  await does("delete", { pages: [keel.id] });
  const { turn } = await turnOf(chat, ["restore", { pages: [{ page: keel.id }] }]);
  await typed(keel, "Mine");
  const { pages: undone } = await take(turn, false);
  expect(undone).toMatchObject([{ id: keel.id, left: [{ what: "page" }] }]);
  expect(await isThere(keel)).toBe(true);
});

test("what the turn deleted and brought back itself is as if nothing had been", async () => {
  const { chat, write, take } = await yard("Rope");
  const rope = await write("Rope", ["Hemp"]);
  const { turn } = await turnOf(
    chat,
    ["delete", { pages: [rope.id] }],
    ["restore", { pages: [{ page: rope.id }] }],
    read(rope),
    edit(rope, "Hemp", "Nylon"),
  );
  await take(turn, false);
  expect(await isThere(rope)).toBe(true);
});

test("what the person deleted it neither sees nor brings back", async () => {
  const { does, refused, write } = await yard("Ballast");
  const own = await write("Ballast", ["Secret stones"]);
  const other = await write("Sail");
  await does("delete", { pages: [other.id] });
  await loom.client.page.remove({ pageId: own.id });
  const { text } = await does("find", { list: "trash" });
  expect(text).toContain("Sail");
  expect(text).not.toContain("Ballast");
  expect(await refused("restore", { pages: [{ page: other.id }, { page: own.id }] })).toMatch(
    /^Nothing was changed, in no Page\. Page 2 of these: .*only they can restore/,
  );
  // All of them or none.
  expect(await isThere(other)).toBe(false);
  expect(await refused("restore", { pages: [{ page: other.id }], lastTurn: true })).toContain(
    "either",
  );
  expect(await refused("restore", {})).toContain("either");
});

test("it reads the Versions of a Page, and goes back to one", async () => {
  const { chat, does, refused, write, take } = await yard("Mast");
  const mast = await write("Mast", ["Spruce"]);
  const { turn } = await turnOf(chat, read(mast), edit(mast, "Spruce", "Steel"), [
    "edit",
    { edits: [{ page: mast.id, title: "Steel mast" }] },
  ]);
  const listed = (await does("read", { page: mast.id, versions: true })).text;
  const [newest, oldest] = [...listed.matchAll(/^- (\d+): .+, by (.+)$/gm)];
  expect([newest![2], oldest![2]]).toEqual(["you", "the person"]);
  const before = Number(oldest![1]);
  const then = (await does("read", { page: mast.id, version: before })).text;
  expect(then).toContain("# Mast\n");
  expect(then).toContain("Spruce");
  expect(then).not.toContain("Steel");

  const back = await turnOf(chat, ["restore", { pages: [{ page: mast.id, version: before }] }]);
  expect(back.turn).not.toBe(turn);
  const now = (await does("read", { page: mast.id })).text;
  expect(now).toContain("Spruce");
  expect(now).toContain("# Mast\n");
  await take(back.turn, false);
  expect((await does("read", { page: mast.id })).text).toContain("# Steel mast");

  expect(await refused("read", { page: mast.id, version: 999_999 })).toContain("no Version");
  expect(await refused("read", { page: mast.id, versions: true, look: true })).toContain("`look`");
  expect(await refused("restore", { pages: [{ page: mast.id, version: 999_999 }] })).toContain(
    "no Version 999999",
  );
  await loom.client.page.setLocked({ pageId: mast.id, locked: true });
  expect(await refused("restore", { pages: [{ page: mast.id, version: before }] })).toContain(
    "locked",
  );
});

test("a row goes back to the values it had, and a Database to its Properties", async () => {
  const { does } = await yard("Tides");
  const made = await does("create", {
    pages: [{ title: "Tides", database: { properties: [{ name: "Height", type: "number" }] } }],
  });
  const database = made.pages![0]!;
  const row = (
    await does("create", { pages: [{ title: "Dawn", in: database.id, values: { Height: 3 } }] })
  ).pages![0]!;
  await does("edit", { edits: [{ page: row.id, values: { Height: 9 } }] });
  const versionOf = async (page: { id: string }) => {
    const { text } = await does("read", { page: page.id, versions: true });
    return Number([...text.matchAll(/^- (\d+): /gm)].at(-1)![1]);
  };
  const first = await versionOf(row);
  expect((await does("read", { page: row.id, version: first })).text).toContain(
    "- Height (Number): 3",
  );
  await does("restore", { pages: [{ page: row.id, version: first }] });
  expect((await does("read", { page: row.id })).text).toContain("- Height (Number): 3");

  await does("read", { page: database.id });
  await does("change_database", {
    database: database.id,
    change: [{ property: "Height", name: "Depth" }],
  });
  const start = await versionOf(database);
  expect((await does("read", { page: database.id, version: start })).text).toContain(
    "Height (Number)",
  );
  await does("restore", { pages: [{ page: database.id, version: start }] });
  expect((await does("read", { page: database.id })).text).toContain("Height (Number)");
});

test("it takes back what it changed the time before, and then the time before that", async () => {
  const { chat, does, refused, write, take } = await yard("Logbook");
  const log = await write("Log", ["Calm"]);
  expect(await refused("restore", { lastTurn: true })).toContain("no Pages before");
  await turnOf(chat, read(log), edit(log, "Calm", "Storm"));
  const made = await turnOf(chat, ["create", { pages: [{ title: "Repairs" }] }]);
  const undone = await does("restore", { lastTurn: true });
  expect(undone.text).toMatch(/\[Repairs\]\(.+\): in the Trash/);
  expect((await does("read", { page: log.id })).text).toContain("Storm");
  expect((await does("restore", { lastTurn: true })).text).toMatch(/\[Log\]\(.+\): as it was/);
  expect((await does("read", { page: log.id })).text).toContain("Calm");
  expect(await refused("restore", { lastTurn: true })).toContain("no Pages before");

  // The person can have it done again, and that is there to be undone once more.
  await take(made.turn, true);
  expect((await pages()).some(({ title }) => title === "Repairs")).toBe(true);
  expect((await does("restore", { lastTurn: true })).text).toContain("Repairs");
});

test("it lists the chats and the Workspaces that it sees", async () => {
  const { does, chat } = await yard("Harbour");
  await yard("Elsewhere");
  const { text, found } = await does("find", { list: "chats" });
  expect(found).toBe(1);
  expect(text).toContain(`(/chats/${chat.id}), this one, last changed`);
  expect((await does("find", { list: "workspaces" })).text).toContain("sees no Workspace");
});
