// A Template that makes rows by itself over Loom's own tools: Claude sets it up by names, as
// the person can. What follows from it is in src/repeats/repeats-wire.test.ts.

import { rowsIn, type Page, type PropertyType } from "@loom/contract";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused, turnOf } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let chores: Page;
let bins: Page;
beforeAll(async () => {
  // A Sunday.
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2027, 0, 10, 8) });
  loom = await connectClient(server);
  const { client } = loom;
  const projectId = (await client.project.add({ name: "House" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null };
  chores = await client.page.create({ ...place, parentId: null, title: "Chores", database: true });
  const add = (name: string, type: PropertyType) =>
    client.database.addProperty({ databaseId: chores.id, name, type });
  await add("Added", "date");
  await add("Due", "date");
  await add("Notes", "text");
  bins = await client.page.create({
    ...place,
    parentId: chores.id,
    title: "Bins",
    template: true,
  });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

async function rows(): Promise<Page[]> {
  for await (const event of await loom.client.page.list()) {
    if (event.type === "snapshot") return rowsIn(event.data, chores);
  }
  return [];
}
const expectRows = (count: number) =>
  vi.waitFor(async () => expect(await rows()).toHaveLength(count), { timeout: 4_000 });

test("Claude has a Template make rows, reads when it does, and has it stop", async () => {
  const change = (repeats: object[]) => ({ database: chores.id, repeats });
  const every = { template: bins.id, every: 2, unit: "week", weekdays: ["thursday"] };
  expect(await refused(chat, "change_database", change([every]))).toContain(
    "hadn't read this Database",
  );
  await did(chat, "read", { page: chores.id });
  const made = await did(chat, "change_database", change([{ ...every, date: "due", ahead: 30 }]));
  const words = "makes a row by itself every 2 weeks on Thursday, a month ahead";
  expect(made.pages![0]!.change).toEqual({ type: "setup", did: [`“Bins” ${words}`] });
  expect(made.text).toContain(
    `[Bins](/pages/${bins.id}) (${words}, from 2027-01-10, with the day in Due)`,
  );
  await expectRows(2);
  expect((await did(chat, "read", { page: bins.id })).text).toContain(
    "It makes rows by itself, every 2 weeks on Thursday",
  );

  expect(await refused(chat, "change_database", change([{ ...every, stop: true }]))).toContain(
    "`stop` goes with nothing but",
  );
  const notes = change([{ ...every, date: "Notes" }]);
  expect(await refused(chat, "change_database", notes)).toContain("Only a Date can say");
  const none = change([{ ...every, until: "2027-01-12" }]);
  expect(await refused(chat, "change_database", none)).toContain("no such day before it ends");

  const stopped = await did(chat, "change_database", change([{ template: bins.id, stop: true }]));
  expect(stopped.pages![0]!.change).toMatchObject({
    did: ["“Bins” makes no rows by itself any more"],
  });
  await expectRows(0);
});

test("the Undo of its turn takes the rows along that nobody changed", async () => {
  await did(chat, "read", { page: chores.id });
  const every = { template: bins.id, unit: "day", ahead: 2 };
  const { turn } = await turnOf(chat, [
    "change_database",
    { database: chores.id, repeats: [every] },
  ]);
  await expectRows(3);
  const undone = await loom.client.session.undoTurn({ sessionId: chat.id, turn, again: false });
  expect(undone.pages.flatMap(({ left }) => left)).toEqual([]);
  await expectRows(0);
});
