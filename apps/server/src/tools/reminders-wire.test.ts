// Reminders over Loom's own tools: Claude sets up when a Date reminds, as the person can.
// What is said then is in src/reminders/reminders-wire.test.ts.

import type { Page } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let loans: Page;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  const projectId = (await loom.client.project.add({ name: "House" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null, parentId: null };
  loans = await loom.client.page.create({ ...place, title: "Loans", database: true });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude has a Date remind, reads when it does, and has it stop", async () => {
  const change = (asked: object) => ({ database: loans.id, ...asked });
  const theDay = { before: 0, at: "09:00" };
  const theEvening = { before: 1, at: "18:00" };
  await did(chat, "read", { page: loans.id });
  const made = await did(
    chat,
    "change_database",
    change({
      add: [
        { name: "Due", type: "date", remind: [theDay] },
        { name: "Who", type: "text" },
      ],
    }),
  );
  expect(made.text).toContain("Due (Date; reminds on the day at 09:00)");
  const more = await did(
    chat,
    "change_database",
    change({ change: [{ property: "Due", remind: [theDay, theEvening] }] }),
  );
  expect(more.pages![0]!.change).toEqual({
    type: "setup",
    did: ["Due reminds the day before at 18:00 and on the day at 09:00"],
  });
  const none = await did(
    chat,
    "change_database",
    change({ change: [{ property: "Due", remind: [] }] }),
  );
  expect(none.text).not.toContain("reminds on");

  expect(
    await refused(
      chat,
      "change_database",
      change({ change: [{ property: "Who", remind: [theDay] }] }),
    ),
  ).toContain("Only a Date, or a Formula that gives one, reminds.");
  expect(
    await refused(
      chat,
      "change_database",
      change({ add: [{ name: "Note", type: "text", remind: [theDay] }] }),
    ),
  ).toContain("`remind` is for a Date, or a Formula that gives one");

  // As one gives the day, in the same call too.
  const formula = "[Due]-7";
  const worked = await did(
    chat,
    "change_database",
    change({
      add: [
        { name: "Pack", type: "formula", formula, remind: [theEvening] },
        { name: "Later", type: "formula", formula: "1+1" },
      ],
      change: [],
    }),
  );
  expect(worked.text).toContain("reminds the day before at 18:00");
  const later = await did(
    chat,
    "change_database",
    change({
      change: [{ property: "Later", formula: "[Due]+7", remind: [theDay] }],
      dueDate: "Pack",
    }),
  );
  expect(later.pages![0]!.change).toMatchObject({
    did: expect.arrayContaining(["Later reminds on the day at 09:00", "Made Pack the due date"]),
  });
});
