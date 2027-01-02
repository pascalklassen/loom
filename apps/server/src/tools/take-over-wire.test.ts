// What an agent did on a copy, taken over for the person without writing it out again
// (docs/adr/0012-agents-test-on-a-copy.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rowsIn, type LoomToolInput, type Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let folder: string;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "loom-take-over-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", folder]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
  rmSync(folder, { recursive: true, force: true });
});

type Steps = NonNullable<LoomToolInput<"try_out">["steps"]>;

async function everyPage(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}

async function start(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const calls = async (tool: "try_out" | "take_over" | "create", input: object) =>
    chat.calls(tool, input as Record<string, unknown>);
  const tries = async (steps: Steps, goOn?: true) => {
    const { text, isError } = await calls("try_out", { steps, ...(goOn ? { goOn } : {}) });
    expect(isError).toBe(false);
    expect(text).not.toContain("was refused");
    return text;
  };
  const taken = async (...steps: number[]) => {
    const answer = await calls("take_over", { steps });
    expect({ text: answer.text, isError: answer.isError }).toMatchObject({ isError: false });
    return answer;
  };
  const refused = async (...steps: number[]) => {
    const answer = await calls("take_over", { steps });
    expect(answer.isError).toBe(true);
    return answer.text;
  };
  const pages = async () => (await everyPage()).filter((page) => page.projectId === projectId);
  return { projectId, calls, tries, taken, refused, pages };
}

const trips: Steps = [
  {
    tool: "create",
    input: {
      pages: [
        {
          title: "Trips",
          database: {
            properties: [
              { name: "Days", type: "number" },
              { name: "Go", type: "button", sets: [{ property: "Days", to: 1 }] },
            ],
          },
        },
      ],
    },
  },
  { tool: "create", input: { pages: [{ title: "Test", in: "/pages/new-1" }] } },
  { tool: "press", input: { page: "/pages/new-2", button: "Go" } },
  {
    tool: "create",
    input: { pages: [{ title: "Plan", text: "See [the trips](/pages/new-1)." }] },
  },
];

test("the steps named are done for the person, by the addresses things have there", async () => {
  const { tries, taken, refused, pages } = await start("Travel");
  await tries(trips);
  expect(await pages()).toEqual([]);

  const answer = await taken(1, 4);
  expect(answer.text).toContain("Step 1, create:");
  expect(answer.text).toContain("Step 4, create:");
  expect(answer.pages!.map(({ title }) => title)).toEqual(["Trips", "Plan"]);
  const now = await pages();
  const database = now.find(({ title }) => title === "Trips")!;
  expect(rowsIn(now, database)).toEqual([]);
  expect(now.find(({ title }) => title === "Plan")!.linksTo).toEqual([database.id]);

  // More on the same copy goes on where that was, with numbers of its own.
  const more = await tries(
    [
      {
        tool: "change_database",
        input: { database: "/pages/new-1", add: [{ name: "Cost", type: "number" }] },
      },
      { tool: "create", input: { pages: [{ title: "Oslo", in: "/pages/new-1" }] } },
    ],
    true,
  );
  expect(more).toContain("Step 5, change_database:");
  await taken(5, 6);
  expect(rowsIn(await pages(), database).map(({ title }) => title)).toEqual(["Oslo"]);
  expect(await refused(5)).toContain("taken over already");
});

test("what was read on the copy is known, unless something was changed since", async () => {
  const { projectId, tries, taken, refused, pages, calls } = await start("Papers");
  const at = { projectId, workspaceId: null, parentId: null };
  const mine = await loom.client.page.create({ ...at, title: "Draft" });
  const steps: Steps = [
    { tool: "read", input: { page: mine.id } },
    { tool: "edit", input: { edits: [{ page: mine.id, passages: [{ new: "An ending." }] }] } },
  ];
  await tries(steps);
  await taken(2);

  const other = await loom.client.page.create({ ...at, title: "Other" });
  await tries([
    { tool: "read", input: { page: other.id } },
    { tool: "edit", input: { edits: [{ page: other.id, passages: [{ new: "More." }] }] } },
  ]);
  await loom.client.page.create({ ...at, title: "By the person" });
  const no = await refused(2);
  expect(no).toContain("Step 2, edit, was refused");
  expect(no).toContain("You hadn't read one of these Pages");
  expect((await pages()).map(({ title }) => title)).toHaveLength(3);
  expect((await calls("take_over", { steps: [9] })).text).toContain("There is no step 9");
});

test("a step is refused that goes by what only the copy has, or that changes nothing", async () => {
  const { tries, refused, pages } = await start("Loose");
  await tries(trips);
  expect(await refused(4)).toContain("Step 4 is about a Page that step 1 makes");
  expect(await refused(1, 3)).toContain("only the person does");
  await tries([{ tool: "find", input: {} }], true);
  expect(await refused(5)).toContain("only looks");
  expect(await pages()).toEqual([]);
});

test("without a copy there is nothing to take over", async () => {
  const { refused } = await start("Nothing");
  expect(await refused(1)).toContain("The copy of your last call is gone");
});
