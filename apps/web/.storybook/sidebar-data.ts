// What the sidebar's stories hold: loom-reimagined with a Workspace in each
// state and three closed ones, loom-docs with one, and dotfiles with none.

import type { Project, Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleProjects } from "./story-data.ts";
import { sampleSessions } from "../src/chats/chat-samples.ts";
import { sessionsQuery } from "../src/chats/sessions-query.ts";
import { seedCheckoutFiles } from "../src/files/file-samples.ts";
import { projectsQuery } from "../src/projects/projects-query.ts";
import { orpc } from "../src/rpc/client.ts";
import { devicesQuery } from "../src/settings/devices-query.ts";
import { layoutQueryKey } from "../src/workbench/layout-query.ts";
import { seedChange } from "../src/workspaces/workspace-samples.ts";
import { seedWorkspaceStream, workspacesQuery } from "../src/workspaces/workspaces-query.ts";

const minute = 60_000;
const now = Date.now();

export const dotfiles: Project = {
  ...sampleProjects[0]!,
  id: "dotfiles",
  name: "dotfiles",
  addedAt: 2,
};

export const ids = {
  needsYou: "1a000000-0000-4000-8000-000000000001",
  working: "1a000000-0000-4000-8000-000000000002",
  idle: "1a000000-0000-4000-8000-000000000003",
  chats: "1a000000-0000-4000-8000-000000000004",
  settingUp: "1a000000-0000-4000-8000-000000000005",
  setupFailed: "1a000000-0000-4000-8000-000000000006",
  landed: "1a000000-0000-4000-8000-000000000007",
  closed: "1a000000-0000-4000-8000-000000000008",
  failed: "1a000000-0000-4000-8000-000000000009",
  docs: "1a000000-0000-4000-8000-00000000000a",
};

export function sampleWorkspace(
  id: string,
  title: string,
  createdAt: number,
  more: Partial<Workspace> = {},
): Workspace {
  const slug = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");
  return {
    id,
    projectId: "loom",
    title,
    state: "open",
    worktree: {
      path: `D:\\loom-worktrees\\loom\\${slug}`,
      branch: `loom/${slug}`,
      baseBranch: "main",
      branchKept: null,
      notes: [],
    },
    sessionId: id.replace("1a", "5e"),
    setup: null,
    check: null,
    landing: null,
    source: null,
    lastError: null,
    createdAt,
    updatedAt: now - 6 * 60 * minute,
    ...more,
  };
}

export function workspaceSession(
  workspaceId: string,
  state: Session["state"],
  updatedAt = now - 30 * minute,
  id = workspaceId.replace("1a", "5e"),
): Session {
  return {
    id,
    projectId: "loom",
    workspaceId,
    kind: "chat",
    title: "A chat",
    agent: "claude",
    state,
    permissionMode: "ask",
    toolSet: "everything",
    lastTurn: state === "idle" ? { verdict: "success", at: updatedAt } : null,
    createdAt: 0,
    updatedAt,
  };
}

const run = (kind: "setup" | "check", state: "passed" | "failed", exitCode: number | null) => ({
  id: "0c000000-0000-4000-8000-000000000001",
  kind,
  command: kind === "setup" ? "pnpm install" : "pnpm check",
  state,
  exitCode,
  output: "",
  startedAt: 0,
  endedAt: 1,
});

const landing = {
  route: "pr" as const,
  commit: "abc1234",
  prUrl: "https://github.com/example/loom/pull/12",
  checkOverride: null,
  at: now - 2 * 24 * 60 * minute,
  note: null,
};

export const workspaces: Workspace[] = [
  sampleWorkspace(ids.needsYou, "Rewrite the README", 6),
  sampleWorkspace(ids.working, "Make the app fit a phone", 5),
  sampleWorkspace(ids.idle, "Rename the Chat page", 4, { check: run("check", "passed", 0) }),
  sampleWorkspace(
    ids.chats,
    "Make the checkout faster when the repository holds thousands of files",
    3,
    {
      check: run("check", "failed", 1),
    },
  ),
  sampleWorkspace(ids.settingUp, "Add a Linux build", 7, { state: "setting-up", sessionId: null }),
  sampleWorkspace(ids.setupFailed, "Split the server entry", 2, {
    state: "setup-failed",
    sessionId: null,
    setup: run("setup", "failed", 1),
  }),
  sampleWorkspace(ids.landed, "Fix the flaky test", 1, {
    state: "closed",
    landing,
    updatedAt: now - 2 * 24 * 60 * minute,
  }),
  sampleWorkspace(ids.closed, "Try a new palette", 1, {
    state: "closed",
    updatedAt: now - 3 * 24 * 60 * minute,
  }),
  sampleWorkspace(ids.failed, "Bump Electron", 1, {
    state: "failed",
    worktree: null,
    sessionId: null,
    updatedAt: now - 5 * 24 * 60 * minute,
  }),
  sampleWorkspace(ids.docs, "Read the sidebar code", 1, {
    projectId: "docs",
    updatedAt: now - 26 * 60 * minute,
  }),
];

export const workspaceSessions: Session[] = [
  workspaceSession(ids.needsYou, "needs-you"),
  workspaceSession(ids.needsYou, "idle", now - 40 * minute, "5e000000-0000-4000-8000-0000000000b1"),
  workspaceSession(ids.working, "working"),
  workspaceSession(ids.idle, "idle", now - 5 * minute),
  workspaceSession(ids.chats, "idle", now - 2 * 60 * minute),
  workspaceSession(
    ids.chats,
    "idle",
    now - 3 * 60 * minute,
    "5e000000-0000-4000-8000-0000000000b2",
  ),
  workspaceSession(
    ids.chats,
    "idle",
    now - 4 * 60 * minute,
    "5e000000-0000-4000-8000-0000000000b3",
  ),
  { ...workspaceSession(ids.docs, "idle", now - 26 * 60 * minute), projectId: "docs" },
];

/** loom-reimagined's Chats: more than have a row, one of which waits for the person. */
export const chats: Session[] = [
  ...sampleSessions,
  ...["Pick a font for the editor", "Why does the build cache miss?"].map((title, index) => ({
    ...sampleSessions[1]!,
    id: `5e000000-0000-4000-8000-0000000000c${index}`,
    title,
  })),
].map((chat, index) => ({ ...chat, updatedAt: now - (12 + index * 95) * minute }));

/** Three Projects with all of it. Returns the cleanup, which `seeded` hands on. */
export function seedSidebar(queryClient: QueryClient): () => void {
  queryClient.setQueryData(projectsQuery.queryKey, [...sampleProjects, dotfiles]);
  queryClient.setQueryData(workspacesQuery.queryKey, workspaces);
  queryClient.setQueryData(sessionsQuery.queryKey, [...workspaceSessions, ...chats]);
  // Settings lists who is signed in: this window, with no other Device.
  queryClient.setQueryData(devicesQuery.queryKey, []);
  queryClient.setQueryData(orpc.device.self.queryKey(), { deviceId: null });
  queryClient.setQueryData(orpc.workspace.baseBranches.queryKey({ input: { projectId: "loom" } }), {
    default: "main",
    branches: [{ name: "main", remote: true }],
    prefix: "pascalklassen",
  });
  for (const { id } of [...sampleProjects, dotfiles]) {
    seedCheckoutFiles(queryClient, { projectId: id });
  }
  for (const { id } of workspaces) {
    seedCheckoutFiles(queryClient, { workspaceId: id });
    queryClient.setQueryData(layoutQueryKey({ workspaceId: id }), null);
    seedChange(queryClient, id);
  }
  // New Workspace opens on what the Project has to make one from, or on an issue by its number.
  for (const query of ["", "#12"]) {
    queryClient.setQueryData(
      orpc.workspace.createFrom.queryKey({ input: { projectId: "loom", query, among: "all" } }),
      {
        items: [
          {
            kind: "issue" as const,
            number: 12,
            title: "Show how old a Workspace is",
            url: "https://github.com/example/loom/issues/12",
            headBranch: null,
            fromFork: false,
            workspaceId: null,
          },
        ],
        branches: [],
        elsewhere: null,
        githubError: null,
      },
    );
  }
  const undo = workspaces.map((workspace) =>
    seedWorkspaceStream({
      workspace,
      output: { setup: "", check: "" },
      sessions: workspaceSessions.filter(({ workspaceId }) => workspaceId === workspace.id),
    }),
  );
  return () => {
    for (const each of undo) each();
  };
}

const names =
  "loom docs dotfiles garden recipes kiln ledger atlas almanac press quill orchard tide lantern pinboard";

/** Fifteen Projects, each with two Workspaces and five Chats. */
export function seedFifteen(queryClient: QueryClient): void {
  const projects = names
    .split(" ")
    .map((name, addedAt): Project => ({ ...dotfiles, id: name, name, addedAt }));
  queryClient.setQueryData(projectsQuery.queryKey, projects);
  queryClient.setQueryData(
    workspacesQuery.queryKey,
    projects.flatMap(({ id, name }, at) =>
      ["Tidy the README", "Bump the dependencies"].map((title, index) =>
        sampleWorkspace(
          `1a000000-0000-4000-8000-0000000${String(at * 2 + index).padStart(5, "0")}`,
          `${title} of ${name}`,
          index,
          { projectId: id, sessionId: null },
        ),
      ),
    ),
  );
  queryClient.setQueryData(
    sessionsQuery.queryKey,
    projects.flatMap(({ id, name }, at) =>
      Array.from({ length: 5 }, (_, index) => ({
        ...sampleSessions[1]!,
        id: `5e000000-0000-4000-8000-0000000${String(at * 5 + index).padStart(5, "0")}`,
        projectId: id,
        title: `Question ${index + 1} about ${name}`,
      })),
    ),
  );
}

/** A Project that isn't about code. */
export const garden: Project = {
  id: "garden",
  name: "Garden",
  path: null,
  baseBranch: null,
  addedAt: 3,
  setupCommand: null,
  checkCommand: null,
  instructions: null,
};

/** Garden as the oldest, before the two that are about code. */
export const gardenFirst: Project[] = [garden, ...sampleProjects].map((project, addedAt) => ({
  ...project,
  addedAt,
}));
