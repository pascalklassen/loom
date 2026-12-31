// Claude gives a Database an ID, hears which number each row got, and finds a row by it.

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
  server = await spawnServer(["--agent", "fake"]);
  loom = await connectClient(server);
  const projectId = (await loom.client.project.add({ name: "Boats" })).id;
  chat = await AgentChat.start(loom, projectId);
  const place = { projectId, workspaceId: null, parentId: null };
  jobs = await loom.client.page.create({ ...place, title: "Jobs", database: true });
});
afterAll(async () => {
  loom?.close();
  await server?.stop();
});

test("Claude adds an ID, reads and finds rows by it, and can't change one", async () => {
  const change = (asked: object) => ({ database: jobs.id, ...asked });
  await did(chat, "read", { page: jobs.id });
  const made = await did(
    chat,
    "change_database",
    change({ add: [{ name: "Nr", type: "id", prefix: "JOB" }] }),
  );
  expect(made.text).toContain("Nr (ID; Loom gives each row the next number, such as JOB-12)");

  const pages = ["Hull", "Mast", "Keel"].map((title) => ({ title, in: jobs.id }));
  const rows = await did(chat, "create", { pages });
  expect(rows.text).toContain("Loom set Nr to JOB-1");
  expect(rows.text).toContain("Loom set Nr to JOB-3");
  const page = rows.pages![1]!.id;
  expect((await did(chat, "read", { page })).text).toContain("JOB-2");

  const find = async (where: object) =>
    (await did(chat, "find", { in: jobs.id, where: [{ property: "Nr", ...where }] })).text;
  expect(await find({ is: "JOB-2" })).toContain("Mast");
  expect(await find({ is: "JOB-2" })).not.toContain("Keel");
  const later = await find({ from: 2 });
  expect(later).toContain("Keel");
  expect(later).not.toContain("Hull");

  expect(await refused(chat, "edit", { edits: [{ page, values: { Nr: 7 } }] })).toContain(
    "Loom gives each row its number itself",
  );
  expect(
    await refused(
      chat,
      "change_database",
      change({ add: [{ name: "Hours", type: "number", prefix: "H" }] }),
    ),
  ).toContain("`prefix` is for an ID");
  const other = await did(
    chat,
    "change_database",
    change({ change: [{ property: "Nr", prefix: null }] }),
  );
  expect(other.text).toContain("such as 12)");
});
