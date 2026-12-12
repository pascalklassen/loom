// Workspaces, live from the server (plan step 5.3, docs/decisions/workspaces.md). The
// list changes when a workspace's state does. A workspace's setup output is hot data, so
// it comes through the workspace's own stream in the live store. Screens read a
// workspace's Sessions from the Session list (chats/sessions-query.ts), as they
// read every Session's state; the stream's copy keeps its snapshot whole.

import { useQuery } from "@tanstack/react-query";
import {
  applyListDelta,
  type ListDelta,
  type Workspace,
  type WorkspaceDelta,
  type WorkspaceSnapshot,
} from "@loom/contract";
import { liveQueryOptions, streamOf } from "../live/live-query.ts";
import { seedLive, useLive, type LiveSource } from "../live/live-store.ts";
import { client } from "../rpc/client.ts";

export const workspacesQuery = liveQueryOptions<Workspace[], ListDelta<Workspace>>({
  queryKey: ["workspace", "list"],
  open: (resumeFrom, signal) =>
    streamOf(client.workspace.list(undefined, { lastEventId: resumeFrom, signal })),
  apply: applyListDelta,
});

/** A Project's workspaces, newest first. */
export function useProjectWorkspaces(projectId: string): Workspace[] {
  return (
    useQuery({
      ...workspacesQuery,
      select: (workspaces) => workspaces.filter((workspace) => workspace.projectId === projectId),
    }).data ?? []
  );
}

/** One workspace from the list, or undefined until it arrives. */
export function useWorkspace(workspaceId: string): Workspace | undefined {
  return useQuery({
    ...workspacesQuery,
    select: (workspaces) => workspaces.find((workspace) => workspace.id === workspaceId),
  }).data;
}

/** Output beyond this is dropped from the front, as on the server. */
const maxOutputChars = 256 * 1024;

export function applyWorkspaceDelta(
  value: WorkspaceSnapshot,
  delta: WorkspaceDelta,
): WorkspaceSnapshot {
  switch (delta.type) {
    case "workspace":
      return { ...value, workspace: delta.workspace };
    case "output":
      return {
        ...value,
        output: {
          ...value.output,
          [delta.command]: (value.output[delta.command] + delta.text).slice(-maxOutputChars),
        },
      };
    case "output-reset":
      return { ...value, output: { ...value.output, [delta.command]: "" } };
    // File events and git status go to Query (files/file-events.ts), not into the snapshot.
    case "files":
    case "git-status":
    case "watching":
      return value;
    case "session": {
      // A Session it doesn't know yet is the newest: a new thread.
      const known = value.sessions.some((session) => session.id === delta.session.id);
      return {
        ...value,
        sessions: known
          ? value.sessions.map((session) =>
              session.id === delta.session.id ? delta.session : session,
            )
          : [delta.session, ...value.sessions],
      };
    }
  }
}

/** A story's workspace stream: the snapshot, with nothing connected. Returns the cleanup. */
export function seedWorkspaceStream(snapshot: WorkspaceSnapshot): () => void {
  return seedLive(workspaceSource(snapshot.workspace.id).key, snapshot);
}

export function workspaceSource(
  workspaceId: string,
): LiveSource<WorkspaceSnapshot, WorkspaceDelta> {
  return {
    key: `workspace:${workspaceId}`,
    open: (resumeFrom, signal) =>
      streamOf(client.workspace.subscribe({ workspaceId }, { lastEventId: resumeFrom, signal })),
    apply: applyWorkspaceDelta,
  };
}

const sources = new Map<string, LiveSource<WorkspaceSnapshot, WorkspaceDelta>>();

/** The workspace and its setup and check output, kept live while mounted. */
export function useWorkspaceStream(workspaceId: string): WorkspaceSnapshot | undefined {
  let source = sources.get(workspaceId);
  if (!source) {
    source = workspaceSource(workspaceId);
    sources.set(workspaceId, source);
  }
  return useLive(source).value;
}
