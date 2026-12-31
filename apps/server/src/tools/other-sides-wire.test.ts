// Claude and the other side of a link, over the wire: it adds one, reads what it shows, and
// changes the links in the rows that hold them. Of rows in another Project it is told nothing
// (docs/adr/0007-agents-see-one-project.md).

import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { DatabaseList, databaseOf, rowIn } from "../testing/linked-databases.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let list: DatabaseList;
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  list = await DatabaseList.open(loom);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

/** Notes that link to Topics, which are in another Project if `apart`. */
async function yard(name: string, { apart = false } = {}) {
  const { client } = loom;
  const { id: projectId } = await client.project.add({ name });
  const other = apart ? (await client.project.add({ name: `${name} apart` })).id : projectId;
  const topics = await databaseOf(loom, projectId, "Topics", []);
  const notes = await databaseOf(loom, other, "Zephyr notes", [
    { name: "Topic", type: "pages", linksTo: topics.id },
    { name: "Loose", type: "pages" },
  ]);
  const light = await rowIn(loom, projectId, topics, "Light");
  const one = await rowIn(loom, other, notes, "Nightjar", { Topic: [light.id] });
  const chat = await AgentChat.start(loom, projectId, "full-access");
  return { chat, topics, notes, light, one };
}

test("Claude adds the other side of a link and reads what links to a row", async () => {
  const { chat, topics, notes, light, one } = await yard("Hull");
  const add = [
    { name: "Said in", type: "pages" as const, linksTo: notes.id, otherSideOf: "Topic" },
  ];
  await did(chat, "read", { page: topics.id });
  await did(chat, "change_database", { database: topics.id, add });
  await vi.waitFor(() => expect(list.property(topics.id, "Said in")).toBeDefined());
  expect(list.property(topics.id, "Said in")).toMatchObject({
    mirrors: notes.ids["Topic"],
    linksTo: notes.id,
  });
  expect((await did(chat, "read", { page: light.id })).text).toContain(
    `[Nightjar](/pages/${one.id})`,
  );

  const twice = await refused(chat, "change_database", {
    database: topics.id,
    add: [{ ...add[0]!, name: "Once more" }],
  });
  expect(twice).toContain("another Property shows the other side of it already");
  const loose = await refused(chat, "change_database", {
    database: topics.id,
    add: [{ ...add[0]!, name: "Loosely", otherSideOf: "Loose" }],
  });
  expect(loose).toContain("links to this Database alone");
});

test("A link is changed in the row that holds it", async () => {
  const { chat, topics, light, notes, one } = await yard("Keel");
  await loom.client.database.addProperty({
    databaseId: topics.id,
    name: "Said in",
    type: "pages",
    mirrors: notes.ids["Topic"]!,
  });
  await vi.waitFor(() => expect(list.property(topics.id, "Said in")).toBeDefined());
  for (const { id } of [light, one]) await did(chat, "read", { page: id });
  const message = await refused(chat, "edit", {
    edits: [{ page: light.id, values: { "Said in": [] } }],
  });
  expect(message).toContain("change the link there");
  await did(chat, "edit", { edits: [{ page: one.id, values: { Topic: null } }] });
  expect((await did(chat, "read", { page: light.id })).text).not.toContain("Nightjar");
});

test("What links here from another Project isn't told", async () => {
  const { chat, topics, light, notes } = await yard("Mast", { apart: true });
  await loom.client.database.addProperty({
    databaseId: topics.id,
    name: "Said in",
    type: "pages",
    mirrors: notes.ids["Topic"]!,
  });
  await vi.waitFor(() => expect(list.property(topics.id, "Said in")).toBeDefined());
  const row = (await did(chat, "read", { page: light.id })).text;
  const table = (await did(chat, "read", { page: topics.id })).text;
  expect(row).toContain("Said in (Pages): reads another Project");
  expect(`${row}${table}`).not.toMatch(/zephyr|nightjar/i);
});
