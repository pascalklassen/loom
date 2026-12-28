// The Workspace the pages' stories open: two chats, the current one mid-turn, and
// a change of two files, not committed yet. Another whose chat is done waits to land.

import type { CommandRun, FileDiff, Project, Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import {
  sampleDoneChat,
  sampleSessions,
  sampleStoppedChat,
  sampleWorkspaceChats,
  sampleWorkspaceId,
} from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
import { gitStatusKey, wholeChangeKey, wholeDiffKey } from "../git/git-query.ts";
import { projectsQuery } from "../projects/projects-query.ts";
import { seedWorkspaceStream, workspacesQuery } from "./workspaces-query.ts";

/** The Workspace's current chat, mid-turn. */
export const workingChat = sampleWorkspaceChats[0] as Session;
/** Its older chat, done. */
export const olderChat = sampleWorkspaceChats[1] as Session;

export const sampleWorkspace: Workspace = {
  id: sampleWorkspaceId,
  projectId: "loom",
  title: "Make Loom fit a phone",
  state: "open",
  worktree: {
    path: "D:\\loom-reimagined",
    branch: "loom/make-loom-fit-a-phone",
    baseBranch: "main",
    branchKept: null,
    notes: [],
  },
  sessionId: workingChat.id,
  setup: null,
  check: null,
  landing: null,
  source: null,
  lastError: null,
  createdAt: 0,
  updatedAt: 0,
};

/** Its Session is done and it changed two files, so it waits to land. */
export const doneWorkspace: Workspace = {
  ...sampleWorkspace,
  title: sampleDoneChat.session.title,
  sessionId: sampleDoneChat.session.id,
};

const load = `export async function load(url: URL) {
  const response = await fetch(url);
  if (!response.ok) throw new HttpError(response.status);
  return response.json();
}
`;
const failing = `test("a failed request throws", async () => {
  await expect(load(missing)).rejects.toThrow(HttpError);
});
`;

/** What the two files were, and are. */
const wholeDiffs: FileDiff[] = [
  {
    path: "apps/server/src/fetch.test.ts",
    original: failing,
    modified: `test("a server error is tried three times", async () => {
  await expect(load(broken)).rejects.toThrow(HttpError);
  expect(broken.requests).toBe(3);
});

${failing}`,
    unshown: null,
  },
  {
    path: "apps/server/src/fetch.ts",
    original: load,
    modified: load.replace("url: URL)", "url: URL, { tries = 3 } = {})").replace(
      "  if (!response.ok)",
      `  if (response.status >= 500 && tries > 1) {
    await pause(500);
    return load(url, { tries: tries - 1 });
  }
  if (!response.ok)`,
    ),
    unshown: null,
  },
];
const changedFiles = [
  { path: "apps/server/src/fetch.test.ts", additions: 5, deletions: 0 },
  { path: "apps/server/src/fetch.ts", additions: 5, deletions: 1 },
].map((file) => ({ ...file, status: "modified" as const, binary: false }));

/** A Workspace's change: the two files, or as many of them as are given, uncommitted. */
export function seedChange(
  queryClient: QueryClient,
  workspaceId: string,
  files = changedFiles,
): void {
  queryClient.setQueryData(wholeChangeKey(workspaceId), {
    base: "f707c23a2b3c4d5e6f7a8b9c0d1e2f3a4b4c5d6e",
    files,
  });
  queryClient.setQueryData(gitStatusKey(workspaceId), {
    staged: [],
    unstaged: files,
    conflicted: [],
  });
  for (const diff of wholeDiffs) {
    queryClient.setQueryData(wholeDiffKey(workspaceId, diff.path), diff);
  }
}

/** A run of the setup or the Check, each story's under an id of its own. */
export function sampleRun(
  kind: CommandRun["kind"],
  state: CommandRun["state"],
  output = "",
): CommandRun {
  return {
    id: crypto.randomUUID(),
    kind,
    command: kind === "setup" ? "pnpm install" : "pnpm check",
    state,
    exitCode: state === "failed" ? 1 : state === "passed" ? 0 : null,
    output,
    startedAt: 0,
    endedAt: state === "running" ? null : 1,
  };
}

/** The Workspace, changed as the story needs, with its chats, its change and what its commands print. */
export function seedSampleWorkspace(
  queryClient: QueryClient,
  change: Partial<Workspace> = {},
  printed: { setup?: string; check?: string } = {},
): () => void {
  const workspace = { ...sampleWorkspace, ...change };
  const only = [sampleDoneChat.session, sampleStoppedChat.session].find(
    ({ id }) => id === workspace.sessionId,
  );
  const chats = !workspace.sessionId ? [] : only ? [only] : sampleWorkspaceChats;
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(sessionsQuery.queryKey, [...chats, ...sampleSessions]);
  // Its Project has a check command.
  queryClient.setQueryData<Project[]>(projectsQuery.queryKey, (projects) =>
    projects?.map((project) =>
      project.id === workspace.projectId ? { ...project, checkCommand: "pnpm check" } : project,
    ),
  );
  seedChange(queryClient, workspace.id);
  return seedWorkspaceStream({
    workspace,
    output: { setup: "", check: "", ...printed },
    sessions: chats,
  });
}
