// Workbench layouts over the wire (plan step 8.3, docs/decisions/frontend-state.md):
// the server keeps each Workspace's layout, so it comes back after a reload and
// in another browser.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { WorkbenchLayout } from "@loom/contract";
import { afterAll, beforeAll, expect, test } from "vitest";
import { makeRepo } from "../testing/git-repo.ts";
import { spawnServer, type SpawnedServer } from "../testing/spawn-server.ts";
import { connectClient } from "../testing/ws-client.ts";

let server: SpawnedServer;
let repo: string;
let worktrees: string;
beforeAll(async () => {
  repo = await makeRepo("arranged");
  worktrees = mkdtempSync(join(tmpdir(), "loom-wire-worktrees-"));
  server = await spawnServer(["--agent", "fake", "--worktree-root", worktrees]);
});
afterAll(async () => {
  await server?.stop();
  if (repo) rmSync(dirname(repo), { recursive: true, force: true });
  if (worktrees) rmSync(worktrees, { recursive: true, force: true });
});

/** A two-group layout as dockview writes it: the workspace tree beside Settings. */
const arranged: WorkbenchLayout = {
  dockview: {
    grid: {
      root: {
        type: "branch",
        data: [
          {
            type: "leaf",
            data: { id: "1", views: ["workspaces"], activeView: "workspaces" },
            size: 240,
          },
          {
            type: "leaf",
            data: { id: "2", views: ["settings"], activeView: "settings" },
            size: 960,
          },
        ],
        size: 800,
      },
      width: 1200,
      height: 800,
      orientation: "HORIZONTAL",
    },
    panels: {
      workspaces: {
        id: "workspaces",
        contentComponent: "workspaces",
        params: { kind: "workspaces" },
      },
      settings: {
        id: "settings",
        contentComponent: "settings",
        params: { kind: "settings", pinned: true },
      },
    },
    activeGroup: "2",
  },
};

test("a Workspace's layout is stored and read back, by another client too", async () => {
  const first = await connectClient(server);
  const project = await first.client.project.add({ path: repo });
  const workspace = await first.client.workspace.create({ projectId: project.id, text: "hello" });

  expect(await first.client.layout.get({ workspaceId: workspace.id })).toBeNull();
  await first.client.layout.save({ workspaceId: workspace.id, layout: arranged });
  first.close();

  const second = await connectClient(server);
  expect(await second.client.layout.get({ workspaceId: workspace.id })).toEqual(arranged);

  // A later save replaces it whole.
  const moved = structuredClone(arranged);
  moved.dockview.activeGroup = "1";
  await second.client.layout.save({ workspaceId: workspace.id, layout: moved });
  expect(await second.client.layout.get({ workspaceId: workspace.id })).toEqual(moved);
  second.close();
});

test("an unknown Workspace's layout is refused with a code", async () => {
  const { client, close } = await connectClient(server);
  const unknown = crypto.randomUUID();

  const reading = await client.layout.get({ workspaceId: unknown }).catch((error) => error);
  expect(reading).toMatchObject({ code: "NOT_FOUND" });

  const saving = await client.layout
    .save({ workspaceId: unknown, layout: arranged })
    .catch((error) => error);
  expect(saving).toMatchObject({ code: "NOT_FOUND" });
  close();
});
