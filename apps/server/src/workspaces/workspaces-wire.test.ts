// Workspaces over the wire: a refusal reaches the client with its code, so a
// client branches on the reason, never on the words (docs/decisions/workspaces.md).

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workspaceRefusalData, type Workspace } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
let worktrees: string;
beforeAll(async () => {
  repo = await makeRepo("refusing");
  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
});

test("a refused Workspace action carries its reason's code", async () => {
  const { client, close } = await connectClient(server);
  const project = await client.project.add({ path: repo });
  const created = await client.workspace.create({ projectId: project.id, text: "hello" });

  // Wait until it is open: its agent started, and setup can't be retried.
  const events = await client.workspace.subscribe({ workspaceId: created.id });
  for await (const event of events) {
    const workspace: Workspace =
      event.type === "snapshot"
        ? event.data.workspace
        : (event.data as { workspace: Workspace }).workspace;
    if (workspace?.state === "open") break;
  }

  const refusal = await client.workspace
    .retrySetup({ workspaceId: created.id })
    .catch((error) => error);
  expect(refusal).toMatchObject({ code: "CONFLICT", message: expect.any(String) });
  expect(workspaceRefusalData.parse(refusal.data)).toEqual({ reason: "not-ready" });
  close();
});
