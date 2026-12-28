// The Workspace the pages' stories open: two chats, the current one mid-turn.

import type { Session, Workspace } from "@loom/contract";
import type { QueryClient } from "@tanstack/react-query";
import { sampleSessions, sampleWorkspaceChats, sampleWorkspaceId } from "../chats/chat-samples.ts";
import { sessionsQuery } from "../chats/sessions-query.ts";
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

/** The Workspace, changed as the story needs, with its chats and what setup wrote. */
export function seedSampleWorkspace(
  queryClient: QueryClient,
  change: Partial<Workspace> = {},
  setup = "",
): () => void {
  const workspace = { ...sampleWorkspace, ...change };
  const chats = workspace.sessionId ? sampleWorkspaceChats : [];
  queryClient.setQueryData(workspacesQuery.queryKey, [workspace]);
  queryClient.setQueryData(sessionsQuery.queryKey, [...chats, ...sampleSessions]);
  return seedWorkspaceStream({ workspace, output: { setup, check: "" }, sessions: chats });
}
