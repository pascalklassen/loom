// What Claude fills in by itself, set up over Loom's own tools (docs/adr/0024).

import { afterAll, beforeAll, expect, test, vi } from "vitest";
import type { Page } from "@loom/contract";
import { did, refused } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

vi.setConfig({ testTimeout: 30_000 });
/** Claude answers beside everything else that goes on. */
const until = (check: () => void) => vi.waitFor(check, { timeout: 15_000 });
let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let receipts: Page;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 6, 6, 9) });
  loom = await connectClient(server);
  const projectId = (await loom.client.project.add({ name: "House" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null, parentId: null };
  receipts = await loom.client.page.create({ ...place, title: "Receipts", database: true });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude has a Property filled in by itself, reads that it is, and has it stop", async () => {
  const change = (asked: object) => ({ database: receipts.id, ...asked });
  await did(chat, "read", { page: receipts.id });
  const add = [{ name: "Shop", type: "text", filledByClaude: "say Baumarkt" }];
  const made = await did(chat, "change_database", change({ add }));
  expect(made.text).toContain('Shop (Text; Claude fills it in by itself: "say Baumarkt")');
  const window = await DatabaseWindow.open(loom, receipts.id);
  const pages = [{ title: "Paint", in: receipts.id }];
  const row = (await did(chat, "create", { pages })).pages![0]!;
  await server.setClock(new Date(2026, 6, 6, 9, 1));
  await until(() => expect(window.holds(row)).toEqual({ Shop: "Baumarkt" }));

  const status = [{ name: "State", type: "status", filledByClaude: "" }];
  expect(await refused(chat, "change_database", change({ add: status }))).toContain(
    "`filledByClaude` is for a Text",
  );
  const stop = [{ property: "Shop", filledByClaude: null }];
  const none = await did(chat, "change_database", change({ change: stop }));
  expect(none.text).not.toContain("fills it in");
  expect(none.pages![0]!.change).toMatchObject({ did: ["Claude stopped filling in Shop"] });
});
