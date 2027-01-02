// Claude makes a Page twice, over the wire: `create` with `from` copies any Page that the
// chat may change, with all that is in it, as the person's own duplicate does.

import type { LoomToolName, Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function pages(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}

async function yard(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  return {
    projectId,
    chat,
    does: (tool: LoomToolName, input: Record<string, unknown>) => did(chat, tool, input),
    refuses: (page: object) => refused(chat, "create", { pages: [page] }),
    write: (title: string, lines: string[] = [], parentId: string | null = null) =>
      writtenPage(loom, { projectId, workspaceId: null, parentId }, title, lines),
  };
}

test("a Page is copied with what is in it, and the turn's Undo takes the copy away", async () => {
  const { chat, does, refuses, write } = await yard("Boats");
  const plan = await write("Plan", ["Sand the hull"]);
  await write("Paint", ["Two coats"], plan.id);
  const { turn, made } = await turnOf(chat, [
    "create",
    {
      pages: [
        { title: "", from: plan.id },
        { title: "Next year", from: plan.id, icon: "⛵" },
      ],
    },
  ]);
  expect(made.map(({ title }) => title)).toEqual(["Plan (2)", "Next year"]);
  expect(made[0]!.change).toMatchObject({ type: "created", copyOf: "Plan" });
  const [copy, next] = made as [Page, Page];
  expect((await does("read", { page: copy.id })).text).toContain("Sand the hull");
  const all = await pages();
  const inside = all.filter(({ parentId }) => parentId === next.id);
  expect(inside.map(({ title }) => title)).toEqual(["Paint"]);
  expect((await does("read", { page: inside[0]!.id })).text).toContain("Two coats");
  // The one it was copied from stays as it is.
  expect(all.filter(({ parentId }) => parentId === plan.id)).toHaveLength(1);

  await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect((await pages()).map(({ title }) => title).toSorted()).toEqual(
    expect.not.arrayContaining(["Plan (2)", "Next year"]),
  );
  expect(await refuses({ title: "Mine", from: plan.id, template: true })).toContain("no Template");
  expect(await refuses({ title: "Mine", from: "Nowhere" })).toContain("address of a Template or a");
});

test("a Database is copied with its Properties, its Views and its rows", async () => {
  const { does, refuses } = await yard("Stores");
  const made = await does("create", {
    pages: [
      {
        title: "Stores",
        database: {
          properties: [
            { name: "Left", type: "number" },
            { name: "No", type: "id" },
            { name: "Twice", type: "formula", formula: "[Left]*2" },
          ],
        },
      },
    ],
  });
  const { id } = made.pages![0]!;
  await does("create", {
    pages: [
      { title: "Flour", in: id, values: { Left: 3 } },
      { title: "Salt", in: id, values: { Left: 1 } },
    ],
  });
  const copied = await does("create", { pages: [{ title: "Stores of the other boat", from: id }] });
  expect(copied.text).toContain("with 2 Pages in it");
  const copy = copied.pages![0]!.id;
  const { text } = await does("read", { page: copy });
  expect(text).toMatch(/\[Flour\]\(.+\) \| 3 \| 1 \| 6 \|/);
  // A value changed there is none of the first one's.
  const rows = (await does("find", { in: copy })).pages!;
  await does("edit", { edits: [{ page: rows[0]!.id, values: { Left: 9 } }] });
  expect(
    (await does("find", { in: id, totals: [{ property: "Left", total: "sum" }] })).text,
  ).toMatch(/4/);
  expect(await refuses({ title: "X", from: id, text: "Words" })).toContain("takes no `text`");

  // A row keeps its values beside the first one, but for its number.
  const flour = (await does("find", { in: id, words: "Flour" })).pages![0]!;
  const row = (await does("create", { pages: [{ title: "", in: id, from: flour.id }] })).pages![0]!;
  expect(row.title).toBe("Flour (2)");
  const says = (await does("read", { page: row.id })).text;
  expect(says).toContain("- Left (Number): 3");
  expect(says).toContain("- No (ID): 3");
});
