// What Claude tries out on a copy, over the wire: all of Loom works there, and nothing of it
// is seen, kept or said anywhere else.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { attachmentUrl, type LoomToolInput, type Page, type Reminded } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did } from "../testing/claude-calls.ts";
import { DatabaseWindow } from "../testing/database-window.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { file, send } from "../testing/send-attachment.ts";
import { writtenPage } from "../testing/written-page.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

type Tried = LoomToolInput<"try_out">;
type Step = NonNullable<Tried["steps"]>[number];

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

async function everyPage(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}

async function reminded(): Promise<Reminded[]> {
  for await (const event of await loom.client.reminder.open()) {
    if (event.type === "snapshot") return event.data;
  }
  throw new Error("The stream ended");
}

/** A chat that made a Database of expenses with one row, and one of months that adds them up. */
async function budget(name: string) {
  const { id: projectId } = await loom.client.project.add({ name });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const make = async (page: LoomToolInput<"create">["pages"][number]) =>
    (await did(chat, "create", { pages: [page] })).pages![0]!.id;
  const months = await make({
    title: "Months",
    database: { properties: [{ name: "Limit", type: "number" }] },
  });
  const expenses = await make({
    title: "Expenses",
    database: {
      properties: [
        { name: "Amount", type: "number" },
        { name: "Paid", type: "date", remind: [{ before: 0, at: "09:00" }] },
        { name: "Double", type: "formula", formula: "[Amount] * 2" },
        { name: "Pay", type: "button", sets: [{ property: "Paid", to: "today" }] },
      ],
    },
  });
  const rent = await make({ title: "Rent", in: expenses, values: { Amount: 900 } });
  const window = await DatabaseWindow.open(loom, expenses);
  const tries = async (asked: Tried) => (await did(chat, "try_out", asked)).text;
  return { chat, months, expenses, rent, window, tries };
}

test("rows, values, Buttons and a new Property are tried out, and the person's Pages stay as they are", async () => {
  const { expenses, rent, window, tries } = await budget("Flat");
  const before = await everyPage();
  const deltas = window.deltas.length;
  const told = await tries({
    steps: [
      {
        tool: "create",
        input: { pages: [{ title: "Test", in: expenses, values: { Amount: 21 } }] },
      },
      { tool: "press", input: { page: "/pages/new-1", button: "Pay" } },
      { tool: "edit", input: { edits: [{ page: rent, values: { Amount: 5 } }] } },
      {
        tool: "change_database",
        input: {
          database: expenses,
          add: [{ name: "Half", type: "formula", formula: "[Amount] / 2" }],
        },
      },
      { tool: "read", input: { page: expenses } },
    ],
  });
  expect(told).toContain("The person's own Pages are as they were.");
  expect(told).toContain("Step 2, press:\nPressed.");
  expect(told).toMatch(/\[Test\]\(\/pages\/[\w-]+\) \| 21 \| 2027-01-10 \| 42 \| 10\.5 \|/);
  expect(told).toMatch(/\[Rent\]\(\/pages\/[\w-]+\) \| 5 \|  \| 10 \| 2\.5 \|/);

  expect(await everyPage()).toEqual(before);
  expect(window.deltas).toHaveLength(deltas);
  expect(window.setup!.properties.map(({ name }) => name)).not.toContain("Half");
  const real = await tries({ database: expenses, button: "Pay" });
  expect(real).toContain("Paid from empty to 2027-01-10");
  expect(real).not.toContain("Test");
});

test("a whole new Database is tried out before there is one", async () => {
  const { tries } = await budget("Plan");
  const told = await tries({
    steps: [
      {
        tool: "create",
        input: {
          pages: [{ title: "Trips", database: { properties: [{ name: "Days", type: "number" }] } }],
        },
      },
      {
        tool: "create",
        input: { pages: [{ title: "Oslo", in: "/pages/new-1", values: { Days: 4 } }] },
      },
      { tool: "find", input: { in: "/pages/new-1" } },
    ],
  });
  expect(told).toContain("Oslo");
  expect((await everyPage()).map(({ title }) => title)).not.toContain("Trips");
});

test("days go by there: a Template makes its rows and reminders come, and none reaches the person", async () => {
  const { chat, expenses, tries } = await budget("Year");
  const { pages } = await did(chat, "create", {
    pages: [{ title: "Phone", in: expenses, template: true, values: { Amount: 30 } }],
  });
  const template = pages![0]!.id;
  const before = await everyPage();
  const told = await tries({
    steps: [
      {
        tool: "change_database",
        input: {
          database: expenses,
          repeats: [
            { template, every: 1, unit: "month", from: "2027-02-01", date: "Paid", ahead: 1 },
          ],
        },
      },
      { tool: "to_day", input: { day: "2027-03-02" } },
      { tool: "read", input: { page: expenses } },
    ],
  });
  expect(told).toContain("It is the end of 2027-03-02 on the copy now.");
  expect(told).toContain("- Made by itself: [Phone]");
  expect(told).toContain("- Reminded on 2027-02-01: “Today: Phone”");
  expect(told).toContain("| 2027-03-01 |");
  expect(await everyPage()).toEqual(before);
  expect(await reminded()).toEqual([]);
});

test("a refused step ends it, and the next call goes on with the same copy", async () => {
  const { expenses, tries } = await budget("Garage");
  const row = (title: string, values: object): Step => ({
    tool: "create",
    input: { pages: [{ title, in: expenses, values }] },
  });
  const read: Step = { tool: "read", input: { page: expenses } };
  const told = await tries({ steps: [row("One", { Amount: 1 }), row("Two", { Sum: 2 }), read] });
  expect(told).toContain("Step 2, create, was refused, and 1 step after it not done:");
  expect(told).not.toContain("Step 3");
  const more = await tries({ goOn: true, steps: [row("Two", { Amount: 2 }), read] });
  expect(more).toMatch(/\[One\].*\| 1 \|/);
  expect(more).toMatch(/\[Two\].*\| 2 \|/);
  // The next one starts from what there is for the person.
  expect(await tries({ steps: [read] })).not.toContain("[One]");
  expect(await tries({ goOn: true, database: expenses, button: "Pay" })).toContain("[Rent]");
});

test("a file in a Page is read there too", async () => {
  const { id: projectId } = await loom.client.project.add({ name: "Papers" });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  const id = await send(server, loom, "Ropes and paint");
  const page = await writtenPage(loom, { projectId }, "Notes", [file(id, "notes.txt")]);
  const attachment = attachmentUrl(id, "notes.txt");
  const { text } = await did(chat, "try_out", {
    steps: [{ tool: "read", input: { page: page.id, attachment } }],
  });
  expect(text).toContain("Ropes and paint");
});

test("a chat has one copy at a time, and it is gone with Loom", async () => {
  const { expenses, tries } = await budget("Shed");
  const folder = join(server.dataDir, "trials");
  const read: Tried = { steps: [{ tool: "read", input: { page: expenses } }] };
  await tries(read);
  const count = readdirSync(folder).length;
  await tries(read);
  expect(readdirSync(folder)).toHaveLength(count);
  expect(existsSync(join(folder, readdirSync(folder)[0]!, "loom.db"))).toBe(true);
});
