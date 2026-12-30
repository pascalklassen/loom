// What Claude is told after it changed how a Database is set up: the parts it changed, in
// few words, and what the change did beyond them, so that no View drops a filter unseen.

import { afterAll, beforeAll, expect, test } from "vitest";
import { did } from "../testing/claude-calls.ts";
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

/** A chat that made a Database of orders in which nearly everything goes by something else. */
async function orders(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const { pages: made } = await did(chat, "create", {
    pages: [
      {
        title: "Orders",
        database: {
          dueDate: "Due",
          properties: [
            { name: "Price", type: "number" },
            { name: "Amount", type: "number" },
            { name: "Paid", type: "checkbox" },
            { name: "Shelf", type: "choice", choices: ["Top", "Low"] },
            { name: "Due", type: "date" },
            { name: "Sum", type: "formula", formula: "[Price] * [Amount]" },
            {
              name: "Settle",
              type: "button",
              sets: [
                { property: "Paid", to: true },
                { property: "Shelf", to: "Low" },
              ],
            },
          ],
        },
      },
    ],
  });
  const database = made![0]!.id;
  await did(chat, "change_database", {
    database,
    views: [
      {
        name: "Open",
        filters: [{ property: "Paid", test: "unticked" }],
        sorts: [{ property: "Due" }],
      },
    ],
  });
  const change = async (to: object) =>
    (await did(chat, "change_database", { database, ...to })).text;
  return { chat, database, change };
}

const besides = "This changed too";

test("a change is told in a few lines, not as the whole Database", async () => {
  const { change } = await orders("Quay");
  const renamed = await change({ change: [{ property: "Price", name: "Cost" }] });
  expect(renamed).toContain("Changed.");
  expect(renamed).toContain("Cost");
  // Neither the other Properties nor the Views, nor a Formula that only reads otherwise.
  expect(renamed).not.toMatch(/Shelf|Settle|Open|Sum/);
  expect(renamed).not.toContain(besides);

  const formula = "SUM([Cost], [Amount], 1200)";
  const other = await change({ change: [{ property: "Sum", formula }] });
  expect(other).toContain("Sum (Formula; gives a Number)");
  // It has just written the line itself.
  expect(other).not.toContain("1200");

  const view = await change({ views: [{ view: "Open", sorts: [] }] });
  expect(view).toContain(
    "The View Open: a table; rows where all of these are true: Paid is not checked",
  );
  expect(view).not.toContain("Shelf (");

  expect(await change({ views: [{ view: "Open", sorts: [] }] })).toContain("It was so already.");
});

test("deleting a Property names each View that loses by it, in the Pages' texts as well", async () => {
  const { chat, database, change } = await orders("Pier");
  const view = [
    "```view",
    `database: /pages/${database}`,
    'filters: [{"property":"Paid","test":"ticked"}]',
    "```",
  ].join("\n");
  const { pages: made } = await did(chat, "create", { pages: [{ title: "Ledger", text: view }] });
  const told = await change({ change: [{ property: "Paid", delete: true }] });
  const [, after] = told.split(besides);
  expect(after).toContain("The View “Open” is no longer filtered by “Paid is not checked”");
  expect(after).toContain(
    `A View in [Ledger](/pages/${made![0]!.id}) is no longer filtered by “Paid is checked”`,
  );
  expect(after).toContain("The Button Settle: Paid");
  expect(after).not.toContain("Formula");
});

test("so does it name the Formulas that stop working, and the due date that is gone", async () => {
  const { change } = await orders("Slip");
  const sum = await change({ change: [{ property: "Amount", delete: true }] });
  expect(sum.split(besides)[1]).toContain("The Formula Sum doesn't work anymore: ");
  const due = await change({ change: [{ property: "Due", delete: true }] });
  const [, after] = due.split(besides);
  expect(after).toContain("The View “Open” is no longer sorted by Due");
  expect(after).toContain("No Date is the due date anymore, which Due was");
  // It was told of that one before.
  expect(after).not.toContain("Formula");
});
