// A place's own page, as a tab: what the Agent panel showed above a thread.
// - A Workspace: its header (title, branch, state), its setup while it runs or
//   when it failed, the composer that starts its first thread, and then its
//   threads, each opening as a tab.
// - A Project's main checkout: its folder, base branch and Commands, its
//   Chats, and the composer that starts a new one.
// It opens when the person picks the place and nothing else is open. Shown
// while a Workspace sets up, it opens the first thread's tab once its agent
// starts, as the person waits for it.

import { useEffect, useState } from "react";
import { useProjectChats, useWorkspaceThreads } from "../chats/sessions-query.ts";
import { ThreadRows } from "../chats/thread-rows.tsx";
import { useProjects } from "../projects/projects-query.ts";
import { ThreadList } from "./agent-panel.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { Note } from "./note.tsx";
import type { PanelProps } from "./panels.tsx";
import { useWorkbenchPlace } from "./place.ts";
import { useTabOpener } from "./tab-opener.ts";
import { WorkspaceAgent } from "./workspace-agent.tsx";

export function OverviewTab({ active }: PanelProps) {
  const { projectId, workspaceId } = useWorkbenchPlace();
  if (workspaceId) {
    return (
      // The thread's reading column, as a thread tab has it.
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
        <FirstThreadOpens
          key={`opens:${workspaceId}`}
          workspaceId={workspaceId}
          active={active === true}
        />
        <WorkspaceAgent
          key={workspaceId}
          page
          workspaceId={workspaceId}
          thread={(sessionId, workspace) => (
            <WorkspaceThreads workspaceId={workspace.id} current={sessionId} />
          )}
        />
      </div>
    );
  }
  if (projectId) {
    return (
      <div className="mx-auto flex h-full min-h-0 w-full max-w-3xl flex-col">
        <ProjectOverview key={projectId} projectId={projectId} />
      </div>
    );
  }
  return <Note>Choose a Workspace or a Project in the workspace tree.</Note>;
}

/**
 * Opens the Workspace's first thread when its agent starts while the page
 * shows: the person was waiting for it. A Workspace already at work when the
 * page opens is left on its page.
 */
function FirstThreadOpens({ workspaceId, active }: { workspaceId: string; active: boolean }) {
  const workspace = useWorkspace(workspaceId);
  const openTab = useTabOpener();
  const started = Boolean(workspace?.sessionId) && workspace?.state !== "setting-up";
  // Whether the page was waiting when it first saw the Workspace.
  const [waiting, setWaiting] = useState<boolean | null>(null);
  if (waiting === null && workspace) setWaiting(!started);
  useEffect(() => {
    if (!waiting || !started || !active || !workspace?.sessionId) return;
    setWaiting(false);
    openTab({ kind: "thread", path: workspace.sessionId });
  }, [waiting, started, active, workspace?.sessionId, openTab]);
  return null;
}

function WorkspaceThreads({ workspaceId, current }: { workspaceId: string; current: string }) {
  const threads = useWorkspaceThreads(workspaceId);
  return (
    <section
      aria-label="Workspace threads"
      className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto p-4"
    >
      <h2 className="text-row font-semibold">
        Threads <span className="font-normal text-muted-foreground">{threads.length}</span>
      </h2>
      <div className="-mx-2">
        <ThreadRows threads={threads} current={current} />
      </div>
    </section>
  );
}

function ProjectOverview({ projectId }: { projectId: string }) {
  const project = useProjects()?.find((candidate) => candidate.id === projectId);
  const chats = useProjectChats(projectId);
  if (!project) return <Note>This Project is no longer in Loom.</Note>;
  return <ThreadList page project={project} chats={chats} missing={false} focus={false} />;
}
