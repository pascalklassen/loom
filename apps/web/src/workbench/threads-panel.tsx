// The left area's Threads panel: the place's threads, a Workspace's Sessions
// or a Project's Chats, each opening as a tab like a file; "New thread" opens
// the tab whose composer starts one. The left rail switches to it.

import { Button } from "@loom/ui/components/button";
import { Plus } from "lucide-react";
import { useProjectChats, useSessions, useWorkspaceThreads } from "../chats/sessions-query.ts";
import { ThreadRows } from "../chats/thread-rows.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { threadDraft } from "./dock.ts";
import { Note } from "./note.tsx";
import { useActiveTab, useWorkbenchPlace } from "./place.ts";
import { useTabOpener } from "./tab-opener.ts";

export function ThreadsPanel() {
  const { projectId, workspaceId } = useWorkbenchPlace();
  const openTab = useTabOpener();
  const known = projectId !== null;
  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex min-h-9 shrink-0 items-center gap-2 border-b pr-1 pl-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-strong">Threads</h2>
        {known && (
          <Button variant="ghost" size="xs" onClick={() => openTab(threadDraft)}>
            <Plus />
            New thread
          </Button>
        )}
      </div>
      {workspaceId ? (
        <WorkspaceThreadList workspaceId={workspaceId} />
      ) : projectId ? (
        <ProjectThreadList projectId={projectId} />
      ) : (
        <Note>Choose a Workspace or a Project to see its threads.</Note>
      )}
    </div>
  );
}

function WorkspaceThreadList({ workspaceId }: { workspaceId: string }) {
  const threads = useWorkspaceThreads(workspaceId);
  const workspace = useWorkspace(workspaceId);
  return (
    <List threads={threads} loaded={useSessions() !== undefined} current={workspace?.sessionId} />
  );
}

function ProjectThreadList({ projectId }: { projectId: string }) {
  const chats = useProjectChats(projectId);
  return <List threads={chats} loaded={useSessions() !== undefined} />;
}

function List({
  threads,
  loaded,
  current,
}: {
  threads: Parameters<typeof ThreadRows>[0]["threads"];
  loaded: boolean;
  current?: string | null;
}) {
  const active = useActiveTab();
  const shown = active?.startsWith("thread:") ? active.slice("thread:".length) : null;
  if (!loaded) return <Note busy>Loading the threads…</Note>;
  if (threads.length === 0) return <Note>No threads yet. Start one with New thread.</Note>;
  return (
    <div className="min-h-0 flex-1 overflow-auto p-1">
      <ThreadRows threads={threads} current={current} shown={shown} />
    </div>
  );
}
