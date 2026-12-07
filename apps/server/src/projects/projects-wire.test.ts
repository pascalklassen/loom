// Projects over the wire: two clients of the real server, one adding and
// removing, the other following the live list.

import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { applyListDelta, type ListDelta, type Project } from "@loom/contract";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
beforeAll(async () => {
  server = await spawnServer();
  repo = await makeRepo("wired");
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
});

test("a Project added by one client reaches another's live list, and so does its removal", async () => {
  const watcher = await connectClient(server);
  const actor = await connectClient(server);
  const events = await watcher.client.project.list();
  let list: Project[] = [];
  const next = async () => {
    const result = await events.next();
    if (result.done) throw new Error("the list ended");
    const value = result.value;
    list =
      value.type === "snapshot"
        ? value.data
        : applyListDelta(list, value.data as ListDelta<Project>);
    return list;
  };

  expect(await next()).toEqual([]);
  const added = await actor.client.project.add({ path: repo });
  expect(await next()).toEqual([added]);

  await expect(actor.client.project.add({ path: dirname(repo) })).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: expect.stringMatching(/isn't inside a git repository/),
  });

  await actor.client.project.remove({ id: added.id });
  expect(await next()).toEqual([]);

  await events.return();
  watcher.close();
  actor.close();
});
