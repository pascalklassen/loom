// Projects over the wire: two clients of the real server, one adding and
// removing, the other following the live list.

import { rmSync } from "node:fs";
import { dirname } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { applyListDelta, type ListDelta, type Project } from "@loom/contract";
import { runGit } from "../git/git-runner.ts";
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

  // Its repository is taken until it is deleted for good.
  await expect(actor.client.project.add({ path: repo })).rejects.toMatchObject({
    code: "CONFLICT",
    message: expect.stringMatching(/is in the Trash, as the Project wired\. Restore it there$/),
  });
  await actor.client.trash.deleteForGood({ ids: [added.id] });

  await events.return();
  watcher.close();
  actor.close();
});

test("a Project's name and base branch change for every client, and a branch it doesn't have is refused", async () => {
  await runGit(["branch", "develop"], { cwd: repo, kind: "write" });
  const { client, close } = await connectClient(server);
  const added = await client.project.add({ path: repo });
  const update = client.project.update;

  const renamed = await update({ id: added.id, name: "  Wired up ", baseBranch: "develop" });
  // Its address and its commands stay.
  expect(renamed).toEqual({ ...added, name: "Wired up", baseBranch: "develop" });
  await expect(update({ id: added.id, name: "  " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await expect(update({ id: added.id, name: "Half", baseBranch: "gone" })).rejects.toMatchObject({
    code: "BAD_REQUEST",
    message: "Wired up has no branch `gone`",
  });

  const events = await client.project.list();
  expect((await events.next()).value).toMatchObject({ type: "snapshot", data: [renamed] });
  await events.return();
  await client.project.remove({ id: added.id });
  close();
});
