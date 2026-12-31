// When rows were made and last changed, over the wire and by Claude's tools: Loom notes it, so
// it is there for rows from before, and nobody can give it.

import type { Page, PropertyType } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { did, refused } from "../testing/claude-calls.ts";
import { AgentChat } from "../testing/fake-agent.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient, type WsClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let loom: WsClient;
let chat: AgentChat;
let jobs: Page;
const [ids, rows] = [new Map<string, string>(), new Map<string, Page>()];
beforeAll(async () => {
  server = await spawnServer(["--agent", "fake"], { clock: new Date(2026, 6, 6, 9, 5) });
  loom = await connectClient(server);
  const { client } = loom;
  const projectId = (await client.project.add({ name: "Garden" })).id;
  const place = { projectId, workspaceId: null };
  jobs = await client.page.create({ ...place, parentId: null, title: "Jobs", database: true });
  for (const [title, hour] of [
    ["Mow", 9],
    ["Rake", 11],
  ] as const) {
    await server.setClock(new Date(2026, 6, 6, hour, 5));
    rows.set(title, await client.page.create({ ...place, parentId: jobs.id, title }));
  }
  const add = async (name: string, type: PropertyType) =>
    ids.set(
      name,
      (await client.database.addProperty({ databaseId: jobs.id, name, type })).property.id,
    );
  await add("Note", "text");
  await add("Made", "created");
  await add("Changed", "edited");
  await server.setClock(new Date(2026, 6, 7, 14, 30));
  await client.database.setValues({
    rows: [{ page: rows.get("Mow")!.id, values: { [ids.get("Note")!]: "Wet" } }],
  });
  chat = await AgentChat.start(loom, projectId);
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude reads them, and picks rows by them", async () => {
  const read = await did(chat, "read", { page: jobs.id });
  expect(read.text).toContain("Made (Created)");
  expect(read.text).toMatch(/Mow.*\| Wet \| 2026-07-06T09:05 \| 2026-07-07T14:30 \|/);
  expect(read.text).toMatch(/Rake.*\| 2026-07-06T11:05 \| 2026-07-06T11:05 \|/);
  const where = [{ property: "Changed", from: "2026-07-07" }];
  const found = await did(chat, "find", { in: jobs.id, where });
  expect(found.text).toContain("Mow");
  expect(found.text).not.toContain("Rake");
});

test("nobody can give one, be reminded of one or have one due", async () => {
  const { client } = loom;
  const [made, page] = [ids.get("Made")!, rows.get("Mow")!.id];
  const values = { [made]: "2026-01-01" };
  await expect(client.database.setValues({ rows: [{ page, values }] })).rejects.toThrow(
    /notes by itself/,
  );
  const change = { databaseId: jobs.id, propertyId: made };
  const remind = [{ before: 0, at: "09:00" }];
  await expect(client.database.changeProperty({ ...change, remind })).rejects.toThrow(/reminds/);
  await expect(
    client.database.changeType({ ...change, type: "date", emptying: 0 }),
  ).rejects.toThrow(/another type/);
  await expect(client.database.setDueDate(change)).rejects.toThrow(/due date/i);
  expect(await refused(chat, "edit", { edits: [{ page, values: { Made: "today" } }] })).toContain(
    "Loom notes this by itself",
  );
});

test("Claude sorts a View by one", async () => {
  await did(chat, "read", { page: jobs.id });
  const sorted = await did(chat, "change_database", {
    database: jobs.id,
    views: [{ view: "Table", sorts: [{ property: "Changed", down: true }] }],
  });
  expect(sorted.text).toContain("Changed");
});
