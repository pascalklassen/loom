// Rules over Loom's own tools: Claude sets up what follows as a value is given, is told what
// Loom set, and is refused what can't be one.

import type { Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let jobs: Page;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 6, 6, 9) });
  loom = await connectClient(server);
  const projectId = (await loom.client.project.add({ name: "Garden" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null, parentId: null };
  jobs = await loom.client.page.create({ ...place, title: "Jobs", database: true });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude has a Status set others, is told what was set, and has it stop", async () => {
  const change = (asked: object) => did(chat, "change_database", { database: jobs.id, ...asked });
  await did(chat, "read", { page: jobs.id });
  const sets = [
    { property: "Finished", to: "today" },
    { property: "Who", to: "Kim" },
  ];
  const made = await change({
    add: [
      { name: "Finished", type: "date" },
      { name: "Who", type: "text" },
      { name: "State", type: "status", rules: [{ becomes: "Done", sets }] },
    ],
  });
  expect(made.text).toContain("when it becomes Done, sets Finished to today and Who to Kim");

  const row = await did(chat, "create", { pages: [{ title: "Mow", in: jobs.id }] });
  expect(row.text).not.toContain("Loom set");
  const page = row.pages![0]!.id;
  const edited = await did(chat, "edit", { edits: [{ page, values: { State: "Done" } }] });
  expect(edited.text).toContain("Loom put today in Finished. Loom set Who to Kim");
  expect(edited.pages![0]!.change).toMatchObject({
    values: [{ property: "State" }, { property: "Finished" }, { property: "Who" }],
  });
  const done = { title: "Rake", in: jobs.id, values: { State: "Done" } };
  const begun = await did(chat, "create", { pages: [done] });
  expect(begun.text).toContain("Loom put today in Finished. Loom set Who to Kim");

  const refusedOf = (rules: object[], property = "State") =>
    refused(chat, "change_database", { database: jobs.id, change: [{ property, rules }] });
  expect(await refusedOf([{ becomes: "Never", sets }])).toContain("no such value");
  expect(await refusedOf([{ becomes: "Done", sets }], "Who")).toContain("`rules` are for a Status");
  expect(await refusedOf([{ becomes: true, sets }])).toContain("no such value");
  const without = await change({ change: [{ property: "Who", delete: true }] });
  expect(without.text).toContain("When State becomes Done: Who ");
  const never = await change({
    change: [
      {
        property: "State",
        choices: [
          { name: "Given up", part: "done" },
          { choice: "Done", delete: true },
        ],
      },
    ],
  });
  expect(never.text).toContain("What State set as it became Done is over");
  const none = await change({ change: [{ property: "State", rules: [] }] });
  expect(none.text).not.toContain("when it becomes");
  expect(none.pages![0]!.change).toMatchObject({ did: ["Changed what State sets by itself"] });
});
