// Claude has Loom put today in a Date, as the person can, and hears when its own changes did.

import type { Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let accounts: Page;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 6, 15, 9) });
  loom = await connectClient(server);
  const projectId = (await loom.client.project.add({ name: "Money" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null, parentId: null };
  accounts = await loom.client.page.create({ ...place, title: "Accounts", database: true });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude sets it up, and its own rows and changes bring today along", async () => {
  const change = (asked: object) =>
    did(chat, "change_database", { database: accounts.id, ...asked });
  await did(chat, "read", { page: accounts.id });
  const made = await change({
    add: [
      { name: "Balance", type: "number" },
      {
        name: "Updated",
        type: "date",
        setToToday: { newRows: false, whenChanged: ["Balance"] },
      },
      { name: "Opened", type: "date", setToToday: { newRows: true, whenChanged: [] } },
    ],
  });
  expect(made.text).toContain("Updated (Date; Loom sets it to today when Balance changes)");
  expect(made.text).toContain("Opened (Date; Loom sets it to today in each new row)");

  const row = await did(chat, "create", { pages: [{ title: "Savings", in: accounts.id }] });
  expect(row.text).toContain("Loom put today in Opened");
  const page = row.pages![0]!.id;
  const edited = await did(chat, "edit", { edits: [{ page, values: { Balance: 100 } }] });
  expect(edited.text).toContain("Loom put today in Updated");
  expect(edited.pages![0]!.change).toMatchObject({
    values: [{ property: "Balance" }, { property: "Updated" }],
  });
  // It knows the day, so it may change it.
  await did(chat, "edit", { edits: [{ page, values: { Updated: "2026-07-01" } }] });

  const lost = await change({ change: [{ property: "Balance", delete: true }] });
  expect(lost.text).toContain("Updated is no longer set to today when Balance changes");
  const never = await change({
    change: [{ property: "Opened", setToToday: { newRows: false, whenChanged: [] } }],
  });
  expect(never.pages![0]!.change).toMatchObject({ did: ["Loom no longer puts today in Opened"] });
  const refusedOf = (asked: object) =>
    refused(chat, "change_database", { database: accounts.id, ...asked });
  const setToToday = { newRows: true, whenChanged: [] };
  expect(await refusedOf({ add: [{ name: "Note", type: "text", setToToday }] })).toContain(
    "`setToToday` is for a Date",
  );
  expect(
    await refusedOf({
      change: [{ property: "Opened", setToToday: { newRows: false, whenChanged: ["Opened"] } }],
    }),
  ).toContain("can't go by itself");
});
