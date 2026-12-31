// Claude's Try out over the wire, by a clock that is set by hand: what it says a press or a
// reminder will do is what the person's press and the clock then do, and it does neither.

import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

const at = (moment: string) => new Date(`${moment}:00`);
let server: SpawnedServer;
let loom: WsClient;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: at("2027-01-10T08:00") });
  loom = await connectClient(server);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** A chat that made a Database of plants, with a Button and reminders on a Date and on a Formula's. */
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
            { name: "Note", type: "text" },
            { name: "Repot", type: "date", remind: [{ before: 1, at: "18:00" }] },
            {
              name: "Next",
              type: "formula",
              formula: "[Last] + 7",
              remind: [{ before: 0, at: "09:00" }],
            },
            {
              name: "Watered",
              type: "button",
              sets: [
                { property: "Last", to: "today" },
                { property: "Note", to: null },
              ],
            },
          ],
        },
      },
    ],
  });
  const database = pages![0]!.id;
  const { pages: rows } = await did(chat, "create", {
    pages: [
      {
        title: "Fern",
        in: database,
        values: { Last: "2027-01-05", Note: "Dry", Repot: "2027-01-12" },
      },
      { title: "Moss", in: database, values: { Last: "2027-01-10" } },
      { title: "Rose", in: database, values: { State: "Done", Repot: "2027-01-20" } },
    ],
  });
  const [fern, moss, rose] = rows!.map(({ id }) => id) as [string, string, string];
  const window = await DatabaseWindow.open(loom, database);
  const idOf = (called: string) =>
    window.setup!.properties.find((each) => each.name === called)!.id;
  const tries = async (asked: object) => (await did(chat, "try_out", { database, ...asked })).text;
  return { chat, database, window, idOf, tries, fern, moss, rose };
}

test("Claude hears what a press would set in each row, and what Formulas give then", async () => {
  const { tries, window, idOf, fern, moss } = await plants("Greenhouse");
  const deltas = window.deltas.length;
  const told = await tries({ button: "watered" });
  expect(told).toContain(
    `[Fern](/pages/${fern}): Last from 2027-01-05 to 2027-01-10; Note from Dry to empty; Next from 2027-01-12 to 2027-01-17`,
  );
  expect(told).toContain(`[Moss](/pages/${moss}): nothing, as it holds all of it already`);
  expect(window.deltas).toHaveLength(deltas);

  // The person's press does the same.
  const { values } = await loom.client.database.press({ page: fern, propertyId: idOf("Watered") });
  expect(values).toEqual({ [idOf("Last")]: "2027-01-10", [idOf("Note")]: null });
  expect(await tries({ button: "Watered", rows: [fern] })).toContain("as it holds all of it");
});

test("it hears what a Button skips, and that one does nothing any more", async () => {
  const { chat, database, tries } = await plants("Orchard");
  const drop = (property: string) =>
    did(chat, "change_database", { database, change: [{ property, delete: true }] });
  await drop("Note");
  expect(await tries({ button: "Watered" })).toContain("- Note was deleted, so this is skipped");
  await drop("Last");
  expect(await tries({ button: "Watered" })).toContain("All that it set was deleted.");
});

test("Claude hears which reminders come, for which rows none does and why", async () => {
  const { tries, fern, moss, rose } = await plants("Balcony");
  const told = await tries({ reminders: 7 });
  expect(told).toContain("These reminders come until 2027-01-17");
  expect(told).toContain(
    `- Tomorrow (2027-01-11) at 18:00: “Tomorrow: Fern”, for [Fern](/pages/${fern})`,
  );
  expect(told).toContain(`(2027-01-12) at 09:00: “Today: Fern”, for [Fern](/pages/${fern})`);
  expect(told).toContain(`(2027-01-17) at 09:00: “Today: Moss”, for [Moss](/pages/${moss})`);
  expect(told).toContain(`- None by Repot, as they have no day there: [Moss](/pages/${moss})`);
  expect(told).toContain(`- None by Repot, as they are done: [Rose](/pages/${rose})`);
  expect(told).toContain("No device of the person's has notifications on");

  const ofMoss = await tries({ reminders: 3, rows: [moss] });
  expect(ofMoss).toContain("- None.");
  expect(ofMoss).toContain(`- None by Next, as it comes later: [Moss](/pages/${moss})`);
  expect(ofMoss).not.toContain("Fern");
});

test("it hears of a time, and of the reminder that a row has of its own", async () => {
  const { chat, database, tries, fern, moss } = await plants("Terrace");
  await did(chat, "change_database", {
    database,
    change: [{ property: "Repot", remind: [{ minutes: 30 }] }],
  });
  await did(chat, "edit", {
    edits: [{ page: moss, values: { Repot: "2027-01-12T14:30", Last: "2027-01-12 -1dT18:00" } }],
  });
  const told = await tries({ reminders: 7, rows: [fern, moss] });
  expect(told).toContain("(2027-01-12) at 14:00: “Today, 14:30: Moss”");
  expect(told).toContain("(2027-01-11) at 18:00: “Tomorrow: Moss”");
  expect(told).toContain("- None by Repot, as their day has no time to count back from: [Fern]");
});

test("what can't be tried is refused in words", async () => {
  const { chat, database, fern } = await plants("Cellar");
  const no = (asked: object) => refused(chat, "try_out", { database, ...asked });
  expect(await no({})).toContain("Say what to try out: `steps`, `button` or `reminders`.");
  expect(await no({ button: "Last" })).toContain("Last is no Button.");
  expect(await no({ reminders: 7, rows: [database] })).toContain("is no row of this Database");
  expect(await no({ database: fern, reminders: 7 })).toContain("This Page is no Database.");
});

test("the reminder that was told of is the one that comes", async () => {
  const { tries } = await plants("Terrace");
  expect(await tries({ reminders: 1 })).toContain("at 18:00: “Tomorrow: Fern”");
  await server.setClock(at("2027-01-11T18:00"));
  await vi.waitFor(async () => {
    for await (const event of await loom.client.reminder.open()) {
      if (event.type !== "snapshot") continue;
      expect(event.data.flatMap(({ rows }) => rows.map(({ title }) => title))).toContain("Fern");
      return;
    }
  });
});
