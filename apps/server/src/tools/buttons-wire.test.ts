// Claude, and Buttons, over the wire: it sets one up and says what one sets, and never
// presses one: the person does.

import { propertiesOf } from "@loom/databases";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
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

const watered = { property: "Last", to: "today" };

/** A chat that made a Database of plants with a Button and one row. */
async function plants(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages } = await did(chat, "create", {
    pages: [
      {
        title: "Plants",
        database: {
          properties: [
            { name: "State", type: "status" },
            { name: "Last", type: "date" },
            { name: "Amount", type: "number" },
            {
              name: "Watered",
              type: "button",
              sets: [{ property: "state", to: "Done" }, watered],
            },
          ],
        },
      },
    ],
  });
  const databaseId = pages![0]!.id;
  const { pages: rows } = await did(chat, "create", { pages: [{ title: "Fern", in: databaseId }] });
  const window = await DatabaseWindow.open(loom, databaseId);
  const setsNow = () =>
    window.setup!.properties.find((each) => each.name === "Watered")!.sets!.map(({ to }) => to);
  return { chat, databaseId, window, row: rows![0]!, setsNow };
}

test("Claude sets one up, and reads what it sets and no value for it", async () => {
  const { chat, databaseId, row, setsNow } = await plants("Greenhouse");
  expect(setsNow()).toEqual([expect.any(String), { today: true }]);
  const { text } = await did(chat, "read", { page: databaseId });
  expect(text).toContain(
    "Watered (Button; sets State to Done and Last to the day it is pressed when the person presses it)",
  );
  expect(text).toContain("| State | Last | Amount |");
  expect((await did(chat, "read", { page: row.id })).text).not.toContain("- Watered");
});

test("Claude can't press one, ask for one or set what doesn't fit", async () => {
  const { chat, databaseId, row } = await plants("Orchard");
  const edits = [{ page: row.id, values: { Watered: true } }];
  expect(await refused(chat, "edit", { edits })).toContain("which only the person presses");
  const where = [{ property: "Watered", is: true }];
  expect(await refused(chat, "find", { in: databaseId, where })).toContain("holds no value");
  const change = (to: object, property = "Watered") =>
    refused(chat, "change_database", { database: databaseId, change: [{ property, ...to }] });
  expect(await change({ sets: [{ property: "Watered", to: true }] })).toContain(
    "Nothing sets a Formula, a Button",
  );
  expect(await change({ sets: [{ property: "State", to: null }] })).toContain(
    "always has a status",
  );
  expect(await change({ sets: [watered, watered] })).toContain("each Property once");
  expect(await change({ sets: [watered] }, "Amount")).toContain("is for a Button");
  expect(await change({ sets: [{ property: "Amount", to: "lots" }] })).toContain("Amount");
  const views = [{ view: "Table", sorts: [{ property: "Watered" }] }];
  expect(await refused(chat, "change_database", { database: databaseId, views })).toContain(
    "sorted by a Button",
  );
  const add = [{ name: "Again", type: "button" }];
  expect(await refused(chat, "change_database", { database: databaseId, add })).toContain(
    "needs what it sets",
  );
});

test("Claude has one count: days from the press, and more of a number", async () => {
  const { chat, databaseId, setsNow } = await plants("Balcony");
  const change = (sets: object[]) => ({
    database: databaseId,
    change: [{ property: "Watered", sets }],
  });
  const sets = [
    { property: "Last", to: "today + 7" },
    { property: "Amount", to: { add: -1 } },
  ];
  await did(chat, "change_database", change(sets));
  await vi.waitFor(() => expect(setsNow()).toEqual([{ today: true, plus: 7 }, { add: -1 }]));
  expect((await did(chat, "read", { page: databaseId })).text).toContain(
    "sets Last to 7 days after it is pressed and Amount to 1 less when",
  );
  const wrong = [{ property: "Last", to: { add: 1 } }];
  expect(await refused(chat, "change_database", change(wrong))).toContain("Only to a Number");
});

test("Claude has one set something else, and Undo takes it back", async () => {
  const { chat, databaseId, window, setsNow } = await plants("Cellar");
  const before = propertiesOf(window.setup!);
  const { turn, made } = await turnOf(chat, [
    "change_database",
    {
      database: databaseId,
      change: [{ property: "Watered", sets: [{ property: "Amount", to: 2 }] }],
    },
  ]);
  expect(made[0]!.change).toMatchObject({ did: ["Changed what Watered sets"] });
  await vi.waitFor(() => expect(setsNow()).toEqual([2]));
  const undone = await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(undone.pages.flatMap(({ left }) => left)).toEqual([]);
  await vi.waitFor(() => expect(propertiesOf(window.setup!)).toEqual(before));
});
