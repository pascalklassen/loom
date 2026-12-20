// A Workspace's page, as its Overview tab and as the phone's Agent panel: its
// header (title, branch and state), then its threads once its first Session
// exists, or, before that, how its Worktree and setup are doing, with Retry
// and Start anyway when setup failed. Made without a first message, it opens
// on a composer that starts its first thread. Its actions (Land, Close, the
// Check) are in the Changes panel.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { workspaceActions, type Workspace } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Play, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { NewThreadComposer } from "../chats/composer.tsx";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { CodeSpans } from "../code/code-spans.tsx";
import { orpc } from "../rpc/client.ts";
import { OutputLog } from "../workspaces/output-log.tsx";
import { WorkspaceStateIcon, workspaceStateLabel } from "../workspaces/workspace-state.tsx";
import { useWorkspaceStream } from "../workspaces/workspaces-query.ts";

/** What shows once the workspace's first Session exists: its threads. */
export type ThreadSlot = (sessionId: string, workspace: Workspace) => ReactNode;

export function WorkspaceAgent({
  workspaceId,
  thread,
  page = false,
}: {
  workspaceId: string;
  thread: ThreadSlot;
  /** As a tab's page (the Overview): its title is the page's, set as one. */
  page?: boolean;
}) {
  const snapshot = useWorkspaceStream(workspaceId);
  // The working thread, if any, else the current one: what the workspace shows.
  const session = useWorkspaceSession(snapshot?.workspace);
  if (!snapshot) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-row text-muted-foreground"
      >
        Loading the Workspace…
      </div>
    );
  }
  const workspace = snapshot.workspace;
  const showThread = workspace.sessionId !== null && workspace.state !== "setting-up";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <header className="flex min-h-11 shrink-0 items-center gap-2 border-b px-4 py-1.5">
        <WorkspaceStateIcon workspace={workspace} session={session} />
        <h1
          className={
            page
              ? "min-w-0 flex-1 truncate text-xl font-semibold text-strong"
              : "min-w-0 flex-1 truncate text-row font-medium"
          }
        >
          {workspace.title}
        </h1>
        {workspace.worktree && (
          <span className="hidden max-w-60 truncate font-mono text-2xs text-muted-foreground sm:inline">
            {workspace.worktree.branch}
          </span>
        )}
        <span
          data-testid="workspace-state"
          className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
        >
          {workspaceStateLabel(workspace, session)}
        </span>
      </header>
      {showThread ? (
        thread(workspace.sessionId!, workspace)
      ) : workspace.state === "open" ? (
        <NoAgentYet workspace={workspace} />
      ) : (
        <SetupPanel
          workspace={workspace}
          output={snapshot.output.setup}
          canRetry={workspaceActions(workspace, session).retrySetup.allowed}
        />
      )}
    </div>
  );
}

/**
 * A Workspace made without a first message: no agent works in it until the
 * person starts a thread. The composer takes the focus, as the Workspace
 * opens on it.
 */
function NoAgentYet({ workspace }: { workspace: Workspace }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 overflow-auto p-4">
      <p className="text-row text-muted-foreground">
        No agent works here yet. Edit the files yourself, or start one with a message.
      </p>
      {workspace.worktree && workspace.worktree.notes.length > 0 && (
        <ul
          aria-label="Worktree notes"
          className="flex flex-col gap-0.5 text-2xs text-muted-foreground"
        >
          {workspace.worktree.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <NewThreadComposer workspaceId={workspace.id} autoFocus />
    </div>
  );
}

/** The Worktree's notes, the setup output, and what to do when setup failed. */
function SetupPanel({
  workspace,
  output,
  canRetry,
}: {
  workspace: Workspace;
  output: string;
  /** Setup failed: run it again, or start without it. */
  canRetry: boolean;
}) {
  const retry = useMutation({
    ...orpc.workspace.retrySetup.mutationOptions(),
    onError: () => toast.error("Couldn't run setup again"),
  });
  const startAnyway = useMutation({
    ...orpc.workspace.startAnyway.mutationOptions(),
    onError: () => toast.error("Couldn't start the Workspace"),
  });
  // Live output while setup runs; once it ends, the trimmed tail Loom kept.
  const shown = workspace.state === "setting-up" ? output : (workspace.setup?.output ?? output);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <p className="text-row text-muted-foreground">{stageNote(workspace)}</p>
      {workspace.lastError && (
        <p role="alert" className="text-row text-destructive">
          <CodeSpans text={workspace.lastError} />
        </p>
      )}
      {canRetry && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={retry.isPending}
            onClick={() => retry.mutate({ workspaceId: workspace.id })}
          >
            <RotateCcw />
            Run setup again
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={startAnyway.isPending}
            onClick={() => startAnyway.mutate({ workspaceId: workspace.id })}
          >
            <Play />
            Start anyway
          </Button>
        </div>
      )}
      {workspace.worktree && workspace.worktree.notes.length > 0 && (
        <ul
          aria-label="Worktree notes"
          className="flex flex-col gap-0.5 text-2xs text-muted-foreground"
        >
          {workspace.worktree.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {shown && <OutputLog label="Setup output" output={shown} />}
    </div>
  );
}

function stageNote(workspace: Workspace): string {
  switch (workspace.state) {
    case "creating":
      return "Making the Worktree from the base branch…";
    case "setting-up":
      return "Running the Project's setup command. The agent, if it has a first message, starts when it finishes.";
    case "setup-failed":
      return "Setup didn't finish. Run it again, or start the agent without it.";
    case "failed":
      return "The Workspace couldn't start.";
    case "closing":
      return "Removing the Worktree…";
    case "close-failed":
      return "The Worktree wasn't removed. Close the Workspace again from Changes.";
    case "closed":
      return "The Workspace is closed.";
    default:
      return "";
  }
}
