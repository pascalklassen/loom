// "Split this into Tasks", over the wire: what the agent of each kind of chat is told of
// it, and that Loom's tools do it as it is told, a turn that one Undo takes back
// (https://github.com/pascalklassen/loom/issues/23, Splitting a spec into Tasks).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { lineOf, linkTo, writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 30_000 });

let server: SpawnedServer;
let loom: WsClient;
let shop: string;
let garden: string;
const folders: string[] = [];
beforeAll(async () => {
  folders.push(mkdtempSync(join(tmpdir(), "loom-splits-worktrees-")));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folders[0]!]);
  loom = await connectClient(server);
  const repo = await makeRepo("shop");
  folders.push(dirname(repo));
  shop = (await loom.client.project.add({ path: repo, name: "Shop" })).id;
  garden = (await loom.client.project.add({ name: "Garden" })).id;
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  for (const folder of folders) rmSync(folder, { recursive: true, force: true });
});

/** What the chat's agent was told of Loom's tools from the start. */
async function toldTo(chat: AgentChat): Promise<string> {
  const told = (await chat.say("told")).find(({ type }) => type === "text");
  if (told?.type !== "text") throw new Error("It said nothing");
  return told.text;
}

const chatsOf = {
  "one Project": () => AgentChat.start(loom, shop),
  "a Project without a repository": () => AgentChat.start(loom, garden),
  "a Workspace": async () => {
    const { id } = await loom.client.workspace.create({ projectId: shop, text: "hello" });
    return AgentChat.inWorkspace(loom, id);
  },
  "all Projects": () => AgentChat.start(loom, null),
};

test.each([
  ["one Project", "this Project", '"in": "project"'],
  ["a Project without a repository", "this Project", '"in": "project"'],
  ["a Workspace", "this Project", '"in": "project"'],
  ["all Projects", "the spec's Project", '"in": "<that Project>"'],
] as const)(
  "the agent of a chat in %s is told how to split a spec into Tasks, and all of it reaches Claude",
  async (kind, whose, place) => {
    const told = await toldTo(await chatsOf[kind]());
    const words = told.split("\n").find((line) => line.includes("into Tasks"));
    expect(words).toContain(`the Database that ${whose} keeps its Tasks in`);
    expect(words).toContain("read it first: it names the Tasks that link to it already");
    expect(words).toContain("Add only what is missing");
    expect(words).toContain("without asking anything first");
    expect(words).toContain("Give each the first todo status");
    expect(words).toContain("[its title](/pages/<id>)");
    expect(words).toContain(`{ "title": "Tasks", ${place}, "from": "Tasks" }`);
    expect(words).toContain("only the person starts a Task");
    // Claude Code cuts what an MCP server says of itself there.
    expect(told.length).toBeLessThanOrEqual(4096);
  },
);

async function pages(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The list of Pages ended");
}
const there = async (which: readonly { id: string }[]) => {
  const now = new Set((await pages()).map(({ id }) => id));
  return which.filter(({ id }) => now.has(id)).map(({ id }) => id);
};
/** The titles under "Linked from" on a Page. */
const linkedFrom = async ({ id }: Page) =>
  (await pages()).filter(({ linksTo }) => linksTo.includes(id)).map(({ title }) => title);

/** What the statuses of a Database's Tasks are called, by the Task's title; not of those in the Trash. */
async function statuses(databaseId: string): Promise<Record<string, string | undefined>> {
  const titles = new Map((await pages()).map(({ id, title }) => [id, title]));
  for await (const event of await loom.client.database.subscribe({ databaseId })) {
    if (event.type !== "snapshot") continue;
    const { setup, rows } = event.data;
    const status = setup.properties.find(({ type }) => type === "status")!;
    const kept = rows.filter(({ page }) => titles.has(page));
    return Object.fromEntries(
      kept.map(({ page, values }) => [
        titles.get(page),
        status.options!.find(({ id }) => id === values[status.id])?.name,
      ]),
    );
  }
  throw new Error("The Database's stream ended");
}

const steps = ["Count the till", "Print it", "Send it", "Keep it", "Find it", "Delete it"];
/** The call that adds them, as the agent is told to make it. */
const addsTasks = (
  spec: Page,
  database: string,
  { titles = steps, status = "Status" } = {},
): ["create", unknown] => [
  "create",
  {
    pages: titles.map((title) => ({
      title,
      in: database,
      values: { [status]: "To do" },
      text: `As it says under “${title}”.\n\nFrom [${spec.title}](/pages/${spec.id})`,
    })),
  },
];
const undo = (chat: AgentChat, turn: string) =>
  loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });

const specIn = (projectId: string) =>
  writtenPage(loom, { projectId }, "Receipts", ["Every sale has a receipt."]);

test("six Tasks in the Database there is start under its first todo, link back, and go with one Undo", async () => {
  const { client } = loom;
  const spec = await specIn(shop);
  const place = { projectId: shop, workspaceId: null, parentId: null };
  const jobs = await client.page.create({ ...place, title: "Jobs", database: true });
  const { property } = await client.database.addProperty({
    databaseId: jobs.id,
    name: "State",
    type: "status",
  });
  const ofState = { databaseId: jobs.id, propertyId: property.id };
  await client.database.addOption({ ...ofState, name: "Later", part: "todo" });
  await client.page.create({ ...place, parentId: jobs.id, title: "Sweep" });
  // What the person has every new row start as is no matter for these.
  const { option } = await client.database.addOption({ ...ofState, name: "Begun", part: "doing" });
  const begun = await client.page.create({
    ...place,
    parentId: jobs.id,
    title: "Job",
    template: true,
    values: { [property.id]: option.id },
  });
  await client.database.setEveryTemplate({ databaseId: jobs.id, template: begun.id });
  const before = await pages();

  const chat = await AgentChat.start(loom, shop);
  const { turn, made } = await turnOf(
    chat,
    addsTasks(spec, `/pages/${jobs.id}`, { status: "State" }),
  );
  expect(made).toHaveLength(6);
  expect(await statuses(jobs.id)).toEqual({
    Job: "Begun",
    ...Object.fromEntries(["Sweep", ...steps].map((title) => [title, "To do"])),
  });
  expect((await linkedFrom(spec)).toSorted()).toEqual(steps.toSorted());

  const { pages: undone } = await undo(chat, turn);
  expect(undone.filter(({ left }) => left.length > 0)).toEqual([]);
  expect(undone).toHaveLength(6);
  expect((await pages()).map(({ id }) => id).toSorted()).toEqual(
    before.map(({ id }) => id).toSorted(),
  );
  expect(await linkedFrom(spec)).toEqual([]);
});

/** Makes the Database from Loom's Template, as the agent is told to, for the calls after it. */
const makesTasks = (inProject: string): ["create", unknown] => [
  "create",
  { pages: [{ title: "Tasks", in: inProject, from: "Tasks" }] },
];

test.each([
  ["one Project", () => shop, "project"],
  ["a Project without a repository", () => garden, "project"],
  ["a Workspace", () => shop, "project"],
  ["all Projects", () => garden, "Garden"],
] as const)(
  "without a Database for them a chat in %s makes one from Loom's Template in the same turn, and one Undo takes back all of it",
  async (kind, projectOf, inProject) => {
    const spec = await specIn(projectOf());
    const chat = await chatsOf[kind]();
    const before = await pages();
    const { turn, made } = await turnOf(
      chat,
      makesTasks(inProject),
      addsTasks(spec, "/pages/made"),
    );
    const [tasks, ...added] = made;
    expect(added).toHaveLength(6);
    // In the Project itself, also from a Workspace.
    const place = { projectId: projectOf(), workspaceId: null };
    const now = await pages();
    expect(now.find(({ id }) => id === tasks!.id)).toMatchObject({
      ...place,
      parentId: null,
      database: true,
    });
    expect(now.find(({ id }) => id === added[0]!.id)).toMatchObject({
      ...place,
      parentId: tasks!.id,
    });
    expect(await statuses(tasks!.id)).toEqual(
      Object.fromEntries(steps.map((title) => [title, "To do"])),
    );
    expect(await linkedFrom(spec)).toHaveLength(6);

    await undo(chat, turn);
    expect((await pages()).map(({ id }) => id).toSorted()).toEqual(
      before.map(({ id }) => id).toSorted(),
    );
  },
);

test("the spec names the Tasks that link to it, so that asked again Claude adds only the others", async () => {
  const spec = await specIn(shop);
  const first = await AgentChat.start(loom, shop);
  const { made } = await turnOf(
    first,
    makesTasks("project"),
    addsTasks(spec, "/pages/made", { titles: steps.slice(0, 2) }),
  );
  const [tasks, count, print] = made;
  await writtenPage(loom, { projectId: shop }, "Plan", [lineOf(linkTo(spec.id))]);
  await did(first, "edit", { edits: [{ page: count!.id, values: { Status: "Done" } }] });

  // Another chat, which knows nothing of the first.
  const chat = await AgentChat.start(loom, shop);
  const { text } = await did(chat, "read", { page: spec.id });
  const named = text.slice(text.indexOf("Tasks that link to it"));
  expect(named).toContain(
    [
      `- [${steps[0]}](/pages/${count!.id}): Done, in Shop › Tasks`,
      `- [${steps[1]}](/pages/${print!.id}): To do, in Shop › Tasks`,
    ].join("\n"),
  );
  // Only Tasks, of all that links to it.
  expect(named).not.toContain("Plan");

  await loom.client.page.remove({ pageId: tasks!.id });
  expect((await did(chat, "read", { page: spec.id })).text).not.toContain("Tasks that link to it");
});

test("more Tasks than one call takes are still one turn, with one Undo", async () => {
  const spec = await specIn(garden);
  const chat = await AgentChat.start(loom, garden);
  const titles = Array.from({ length: 60 }, (_, index) => `Step ${index + 1}`);
  const { turn, made } = await turnOf(
    chat,
    makesTasks("project"),
    addsTasks(spec, "/pages/made", { titles: titles.slice(0, 50) }),
    addsTasks(spec, "/pages/made", { titles: titles.slice(50) }),
  );
  expect(made).toHaveLength(61);
  await undo(chat, turn);
  expect(await there(made)).toEqual([]);
});

test("a spec of another Project that the person mentions is linked from the Tasks of the chat's own", async () => {
  const spec = await specIn(garden);
  const chat = await AgentChat.start(loom, shop);
  await chat.say("Split this into Tasks", { mentions: [{ pageId: spec.id }] });
  const { made } = await turnOf(chat, makesTasks("project"), addsTasks(spec, "/pages/made"));
  expect((await pages()).find(({ id }) => id === made[1]!.id)).toMatchObject({ projectId: shop });
  expect((await linkedFrom(spec)).toSorted()).toEqual(steps.toSorted());
});

test("a Task that a Workspace was started from stays when the turn is undone, with its Database, until that is closed", async () => {
  const { client } = loom;
  const spec = await specIn(shop);
  const chat = await AgentChat.start(loom, shop);
  const split = async () => {
    const { turn, made } = await turnOf(
      chat,
      makesTasks("project"),
      addsTasks(spec, "/pages/made"),
    );
    const [tasks, started] = made;
    const { id: workspaceId } = await client.workspace.create({
      projectId: shop,
      source: { kind: "page", pageId: started!.id },
      text: "hello",
    });
    await AgentChat.inWorkspace(loom, workspaceId);
    return { turn, made, tasks: tasks!, started: started!, workspaceId };
  };

  const first = await split();
  const { pages: undone } = await undo(chat, first.turn);
  expect(await there(first.made)).toEqual([first.tasks.id, first.started.id]);
  // The chat names the two that were left as they are.
  expect(undone.filter(({ left }) => left.length > 0)).toMatchObject([
    { id: first.tasks.id, left: [{ what: "holds" }] },
    { id: first.started.id, left: [{ what: "page" }] },
  ]);
  // It goes on as any Task does.
  expect(await statuses(first.tasks.id)).toEqual({ [steps[0]!]: "In progress" });
  await client.workspace.close({ workspaceId: first.workspaceId, discard: true });
  expect(await statuses(first.tasks.id)).toEqual({ [steps[0]!]: "To do" });

  const second = await split();
  await client.workspace.close({ workspaceId: second.workspaceId, discard: true });
  await undo(chat, second.turn);
  expect(await there(second.made)).toEqual([]);
});
