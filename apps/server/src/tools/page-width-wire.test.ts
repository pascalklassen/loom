// Claude gives a Page all the width there is, over the wire, which the turn's Undo takes back
// although it is no change to what the Page says; and it is told which Database keeps the
// daily notes.

import type { LoomToolName, Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let projectId: string;
let chat: AgentChat;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  projectId = (await loom.client.project.add({ name: "Charts" })).id;
  chat = await AgentChat.start(loom, projectId, "full-access");
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

const does = (tool: LoomToolName, input: Record<string, unknown>) => did(chat, tool, input);
async function isWide({ id }: Pick<Page, "id">): Promise<boolean | undefined> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data.find((page) => page.id === id)?.wide;
  }
  throw new Error("The stream ended");
}
const wide = ({ id }: Pick<Page, "id">, to: boolean): [LoomToolName, unknown] => [
  "edit",
  { edits: [{ page: id, wide: to }] },
];

test("a Page gets all the width, and the turn's Undo and Redo know it", async () => {
  const page = await writtenPage(loom, { projectId, workspaceId: null, parentId: null }, "Tides");
  const { turn, made } = await turnOf(chat, wide(page, true));
  expect(made).toMatchObject([{ id: page.id, change: { type: "edited", wide: true } }]);
  expect(await isWide(page)).toBe(true);
  expect((await does("read", { page: page.id })).text).toContain("It has all the width there is.");

  const take = (of: string, again: boolean) =>
    loom.client.session.undoTurn({ sessionId: chat.id, turn: of, again });
  await take(turn, false);
  expect(await isWide(page)).toBe(false);
  await take(turn, true);
  expect(await isWide(page)).toBe(true);

  // There and back again in one turn is nothing to undo.
  const both = await turnOf(chat, wide(page, false), wide(page, true));
  await take(both.turn, false);
  expect(await isWide(page)).toBe(true);

  // It can take it back by itself, as the last that it changed.
  await turnOf(chat, wide(page, false));
  await does("restore", { lastTurn: true });
  expect(await isWide(page)).toBe(true);
});

test("a new Page can have all the width from the start", async () => {
  const { pages } = await does("create", { pages: [{ title: "Log", wide: true }] });
  expect(await isWide(pages![0]!)).toBe(true);
});

test("find and read say which Database keeps the daily notes", async () => {
  const made = await does("create", { pages: [{ title: "Days", from: "Daily notes" }] });
  const { id } = made.pages![0]!;
  await does("create", { pages: [{ title: "Others", database: { properties: [] } }] });
  const { text } = await does("find", {});
  expect(text).toMatch(/\[Days\]\(.+\).*keeps the daily notes/);
  expect(text.match(/keeps the daily notes/g)).toHaveLength(1);
  expect((await does("read", { page: id })).text).toContain("It keeps the daily notes");
});
