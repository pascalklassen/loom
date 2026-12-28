// A Workspace's page: its header (title, branch and state), its actions (Land,
// Close, the Check), then its current chat once its first Session exists, or,
// before that, how its Worktree and setup are doing, with Retry and Start anyway
// when setup failed. Made without a first message, it opens on a composer that
// starts its first chat.

import { Button } from "@loom/ui/components/button";
import { toast } from "@loom/ui/components/sonner";
import { workspaceActions, type Workspace } from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Play, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { ChatColumn } from "../chats/chat-column.tsx";
import { NewWorkspaceChatComposer } from "../chats/composer.tsx";
import { rememberChat } from "../chats/last-chat.ts";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { ThreadView } from "../chats/thread-view.tsx";
import { CodeSpans } from "../code/code-spans.tsx";
import { orpc } from "../rpc/client.ts";
import { CodeButton } from "../shell/code-button.tsx";
import type { Checkout } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { TopBarEnd } from "../shell/top-bar.tsx";
import { OutputLog } from "./output-log.tsx";
import { actionErrorStates, WorkspaceActions } from "./workspace-actions.tsx";
import { WorkspaceStateIcon, workspaceStateLabel } from "./workspace-state.tsx";
import { useWorkspaceStream } from "./workspaces-query.ts";

export function WorkspacePage({ projectId, workspaceId }: Checkout & { workspaceId: string }) {
  const snapshot = useWorkspaceStream(workspaceId);
  // The working chat, if any, else the current one: what the Workspace's state is about.
  const session = useWorkspaceSession(snapshot?.workspace);
  useEffect(() => rememberChat({ projectId, workspaceId }, null), [projectId, workspaceId]);
  if (!snapshot) return <Note busy>Loading the Workspace…</Note>;
  const { workspace } = snapshot;
  const { sessionId, worktree } = workspace;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {worktree && (
        <TopBarEnd>
          <CodeButton checkout={{ projectId, workspaceId }} />
        </TopBarEnd>
      )}
      <ChatColumn>
        <header className="flex min-h-11 items-center gap-2 py-1.5">
          <WorkspaceStateIcon workspace={workspace} session={session} />
          <h1 className="min-w-0 flex-1 truncate text-workspace-title text-strong">
            {workspace.title}
          </h1>
          {worktree && (
            <span className="hidden max-w-60 truncate font-mono text-2xs text-muted-foreground sm:inline">
              {worktree.branch}
            </span>
          )}
          <span
            data-testid="workspace-state"
            className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
          >
            {workspaceStateLabel(workspace, session)}
          </span>
        </header>
      </ChatColumn>
      {worktree && (
        <WorkspaceActions
          workspace={workspace}
          session={session}
          checkOutput={snapshot.output.check}
        />
      )}
      {sessionId !== null && workspace.state !== "setting-up" ? (
        <ThreadView key={sessionId} sessionId={sessionId} checkout={worktree?.path ?? null} />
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
 * person starts a chat. The composer takes the focus, as the Workspace
 * opens on it.
 */
function NoAgentYet({ workspace }: { workspace: Workspace }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col justify-end overflow-auto">
      <ChatColumn className="flex flex-col gap-3 pb-3">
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
      </ChatColumn>
      <NewWorkspaceChatComposer workspaceId={workspace.id} autoFocus />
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

  const stage = stageNote(workspace);

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <ChatColumn className="flex flex-col gap-3 pt-3 pb-4">
        {stage && <p className="text-row text-muted-foreground">{stage}</p>}
        {workspace.lastError && !actionErrorStates.has(workspace.state) && (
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
      </ChatColumn>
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
      return "The Worktree wasn't removed. Close the Workspace again.";
    default:
      // Its actions say how a closed one ended.
      return "";
  }
}
