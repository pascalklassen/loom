// A workspace's page (plan step 5.3): its header with the branch and Close, then
// either its setup (while the Worktree is made and set up) or its threads, which
// the Agent panel draws (plan steps 8.4 and 8.12). Its header moves into the workbench
// with plan step 8.11.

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
import {
  workspaceActions,
  type Session,
  type Workspace,
  type WorkspaceRefusal,
  type WorkspaceSnapshot,
} from "@loom/contract";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileDiff, Play, RotateCcw, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useWorkspaceSession } from "../chats/sessions-query.ts";
import { orpc } from "../rpc/client.ts";
import { CheckBar } from "./check-bar.tsx";
import { LandButton } from "./land-dialog.tsx";
import { OutputLog } from "./output-log.tsx";
import { refusalOf } from "./workspace-refusal.ts";
import { WorkspaceStateIcon, workspaceStateLabel } from "./workspace-state.tsx";
import { useWorkspaceStream } from "./workspaces-query.ts";

/** What shows once the workspace's first Session exists: its threads. */
export type ThreadSlot = (sessionId: string, workspace: Workspace) => ReactNode;

export function WorkspaceView({
  workspaceId,
  actions,
  thread,
}: {
  workspaceId: string;
  actions?: ReactNode;
  thread: ThreadSlot;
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
        Loading the workspace…
      </div>
    );
  }
  return (
    <WorkspacePage
      workspace={snapshot.workspace}
      output={snapshot.output}
      session={session}
      actions={actions}
      thread={thread}
    />
  );
}

/** Withheld only until the agent's turn or the Check ends: Land shows, disabled. */
const landWaitsFor = new Set<WorkspaceRefusal>([
  "agent-working",
  "check-running",
  "agent-not-started",
]);

/**
 * A loaded workspace's page. What it offers is what the Workspace lifecycle
 * allows now (docs/decisions/workspaces.md), never a rule of its own.
 */
export function WorkspacePage({
  workspace,
  output,
  session,
  actions,
  thread,
}: {
  workspace: Workspace;
  output: WorkspaceSnapshot["output"];
  /** The Session the workspace shows (`workspaceSession`), once the client knows it. */
  session?: Session | undefined;
  actions?: ReactNode;
  thread: ThreadSlot;
}) {
  const can = workspaceActions(workspace, session);
  const showThread = workspace.sessionId !== null && workspace.state !== "setting-up";
  const land = can.land;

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
        {can.changes.allowed && (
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
        {(land.allowed || landWaitsFor.has(land.reason)) && (
          <LandButton workspace={workspace} disabled={!land.allowed} />
        )}
        {(can.close.allowed || can.close.reason === "in-progress") && (
          <CloseWorkspaceButton workspace={workspace} allowed={can.close.allowed} />
        )}
      </header>
      {workspace.state === "closed" && <ClosedNote workspace={workspace} />}
      {(can.runCheck.allowed || can.runCheck.reason === "check-running") && (
        <CheckBar workspace={workspace} output={output.check} />
      )}
      {showThread ? (
        thread(workspace.sessionId!, workspace)
      ) : (
        <SetupPanel workspace={workspace} output={output.setup} canRetry={can.retrySetup.allowed} />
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
      className="flex flex-col gap-1 border-b px-4 py-2 text-row text-muted-foreground"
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
    onError: () => toast.error("Couldn't start the workspace"),
  });
  // Live output while setup runs; once it ends, the trimmed tail Loom kept.
  const shown = workspace.state === "setting-up" ? output : (workspace.setup?.output ?? output);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <p className="text-row text-muted-foreground">{stageNote(workspace)}</p>
      {workspace.lastError && (
        <p role="alert" className="text-row text-destructive">
          {workspace.lastError}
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
      return "Running the Project's setup command. The agent starts when it finishes.";
    case "setup-failed":
      return "Setup didn't finish. Run it again, or start the agent without it.";
    case "failed":
      return "The workspace couldn't start.";
    case "closing":
      return "Removing the Worktree…";
    case "close-failed":
      return "The Worktree wasn't removed. Close the workspace again.";
    default:
      return "";
  }
}

/** Close, with a second step when the Worktree holds uncommitted changes. */
function CloseWorkspaceButton({ workspace, allowed }: { workspace: Workspace; allowed: boolean }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const close = useMutation({
    ...orpc.workspace.close.mutationOptions(),
    onSuccess: () => setRefusal(null),
    onError: (error, input) => {
      if (!input.discard && refusalOf(error) === "uncommitted-changes") {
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
        disabled={close.isPending || !allowed}
        onClick={() => close.mutate({ workspaceId: workspace.id })}
      >
        <X />
        {close.isPending
          ? "Closing…"
          : workspace.state === "close-failed"
            ? "Close again"
            : "Close"}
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
