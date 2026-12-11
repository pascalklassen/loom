// A workspace's page (plan step 5.3): its header with the branch and Close, then
// either its setup (while the Worktree is made and set up) or its Chat.

import { Button } from "@loom/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@loom/ui/components/dialog";
import { toast } from "@loom/ui/components/sonner";
import type { Workspace } from "@loom/contract";
import { ORPCError } from "@orpc/client";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileDiff, Play, RotateCcw, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ChatView } from "../chats/chat-view.tsx";
import { useSession } from "../chats/sessions-query.ts";
import { orpc } from "../rpc/client.ts";
import { CheckBar } from "./check-bar.tsx";
import { LandButton } from "./land-dialog.tsx";
import { OutputLog } from "./output-log.tsx";
import { WorkspaceStateIcon, workspaceStateLabel } from "./workspace-state.tsx";
import { useWorkspaceStream } from "./workspaces-query.ts";

export function WorkspaceView({
  workspaceId,
  actions,
}: {
  workspaceId: string;
  actions?: ReactNode;
}) {
  const snapshot = useWorkspaceStream(workspaceId);
  const session = useSession(snapshot?.workspace.sessionId);
  if (!snapshot) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
      >
        Loading the workspace…
      </div>
    );
  }
  const { workspace } = snapshot;
  const showChat = workspace.sessionId !== null && workspace.state !== "setting-up";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* On a phone the title keeps the first row, and the actions wrap below it. */}
      <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b px-4 py-1.5">
        <WorkspaceStateIcon workspace={workspace} session={session} />
        <h1 className="min-w-0 flex-1 truncate text-row font-medium max-sm:basis-[calc(100%-8rem)]">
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
        {actions}
        {(workspace.state === "open" || workspace.state === "setup-failed") && (
          <Button size="sm" variant="outline" asChild>
            <Link
              to="/projects/$projectId/workspaces/$workspaceId/changes"
              params={{ projectId: workspace.projectId, workspaceId: workspace.id }}
            >
              <FileDiff />
              Changes
            </Link>
          </Button>
        )}
        {workspace.state === "open" && (
          <LandButton
            workspace={workspace}
            disabled={
              session?.state === "working" ||
              session?.state === "needs-you" ||
              workspace.check?.state === "running"
            }
          />
        )}
        {workspace.state !== "closed" &&
          workspace.state !== "failed" &&
          workspace.state !== "landing" && <CloseWorkspaceButton workspace={workspace} />}
      </header>
      {workspace.state === "closed" && <ClosedNote workspace={workspace} />}
      {(workspace.state === "open" || workspace.state === "setup-failed") && (
        <CheckBar workspace={workspace} output={snapshot.output.check} />
      )}
      {showChat ? (
        <ChatView sessionId={workspace.sessionId!} header={false} />
      ) : (
        <SetupPanel workspace={workspace} output={snapshot.output.setup} />
      )}
    </div>
  );
}

function ClosedNote({ workspace }: { workspace: Workspace }) {
  const branch = workspace.worktree?.branch;
  const landing = workspace.landing;
  return (
    <div
      role="status"
      className="flex flex-col gap-1 border-b px-4 py-2 text-sm text-muted-foreground"
    >
      {landing && (
        <p>
          Landed on {workspace.worktree?.baseBranch} as{" "}
          <span className="font-mono">{landing.commit.slice(0, 10)}</span>
          {landing.prUrl && (
            <>
              {" "}
              through{" "}
              <a
                href={landing.prUrl}
                target="_blank"
                rel="noreferrer"
                className="text-link underline-offset-4 hover:underline"
              >
                {landing.prUrl}
              </a>
            </>
          )}
          .{landing.checkOverride && <> Landed without a green check: “{landing.checkOverride}”</>}
        </p>
      )}
      {landing?.note && <p>{landing.note}</p>}
      <p>
        {workspace.worktree?.branchKept && branch ? (
          <>
            Closed. Its Worktree is removed; the branch <span className="font-mono">{branch}</span>{" "}
            is kept, because its work isn't in {workspace.worktree.baseBranch}.
          </>
        ) : (
          "Closed. Its Worktree and branch are removed."
        )}
      </p>
    </div>
  );
}

/** The Worktree's notes, the setup output, and what to do when setup failed. */
function SetupPanel({ workspace, output }: { workspace: Workspace; output: string }) {
  const retry = useMutation({
    ...orpc.workspace.retrySetup.mutationOptions(),
    onError: () => toast.error("Couldn't run setup again"),
  });
  const startAnyway = useMutation({
    ...orpc.workspace.startAnyway.mutationOptions(),
    onError: () => toast.error("Couldn't start the workspace"),
  });
  // Live output while setup runs; once it ends, the trimmed tail Loom kept.
  const shown = workspace.state === "setting-up" ? output : (workspace.setup?.output ?? output);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <p className="text-sm text-muted-foreground">{stageNote(workspace)}</p>
      {workspace.lastError && (
        <p role="alert" className="text-sm text-destructive">
          {workspace.lastError}
        </p>
      )}
      {workspace.state === "setup-failed" && (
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
      return "Running the Project's setup command. The agent starts when it finishes.";
    case "setup-failed":
      return "Setup didn't finish. Run it again, or start the agent without it.";
    case "failed":
      return "The workspace couldn't start.";
    case "closing":
      return "Removing the Worktree…";
    default:
      return "";
  }
}

/** Close, with a second step when the Worktree holds uncommitted changes. */
function CloseWorkspaceButton({ workspace }: { workspace: Workspace }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const close = useMutation({
    ...orpc.workspace.close.mutationOptions(),
    onSuccess: () => setRefusal(null),
    onError: (error, input) => {
      const uncommitted =
        error instanceof ORPCError &&
        error.code === "CONFLICT" &&
        /uncommitted/.test(error.message);
      if (!input.discard && uncommitted) {
        setRefusal(error.message);
        return;
      }
      toast.error(error instanceof Error ? error.message : "Couldn't close the workspace");
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={close.isPending || workspace.state === "creating"}
        onClick={() => close.mutate({ workspaceId: workspace.id })}
      >
        <X />
        {close.isPending ? "Closing…" : workspace.state === "closing" ? "Close again" : "Close"}
      </Button>
      <Dialog open={refusal !== null} onOpenChange={(open) => !open && setRefusal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Discard uncommitted changes?</DialogTitle>
            <DialogDescription>{refusal}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline" autoFocus>
                Keep the workspace
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={close.isPending}
              onClick={() => close.mutate({ workspaceId: workspace.id, discard: true })}
            >
              Discard and close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
