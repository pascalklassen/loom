// A task's page (plan step 5.3): its header with the branch and Close, then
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
import type { Task } from "@loom/contract";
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
import { TaskStateIcon, taskStateLabel } from "./task-state.tsx";
import { useTaskStream } from "./tasks-query.ts";

export function TaskView({ taskId, actions }: { taskId: string; actions?: ReactNode }) {
  const snapshot = useTaskStream(taskId);
  const session = useSession(snapshot?.task.sessionId);
  if (!snapshot) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
      >
        Loading the task…
      </div>
    );
  }
  const { task } = snapshot;
  const showChat = task.sessionId !== null && task.state !== "setting-up";

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* On a phone the title keeps the first row, and the actions wrap below it. */}
      <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b px-4 py-1.5">
        <TaskStateIcon task={task} session={session} />
        <h1 className="min-w-0 flex-1 truncate text-row font-medium max-sm:basis-[calc(100%-8rem)]">
          {task.title}
        </h1>
        {task.worktree && (
          <span className="hidden max-w-60 truncate font-mono text-2xs text-muted-foreground sm:inline">
            {task.worktree.branch}
          </span>
        )}
        <span
          data-testid="task-state"
          className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
        >
          {taskStateLabel(task, session)}
        </span>
        {actions}
        {(task.state === "open" || task.state === "setup-failed") && (
          <Button size="sm" variant="outline" asChild>
            <Link
              to="/projects/$projectId/tasks/$taskId/changes"
              params={{ projectId: task.projectId, taskId: task.id }}
            >
              <FileDiff />
              Changes
            </Link>
          </Button>
        )}
        {task.state === "open" && (
          <LandButton
            task={task}
            disabled={
              session?.state === "working" ||
              session?.state === "needs-you" ||
              task.check?.state === "running"
            }
          />
        )}
        {task.state !== "closed" && task.state !== "failed" && task.state !== "landing" && (
          <CloseTaskButton task={task} />
        )}
      </header>
      {task.state === "closed" && <ClosedNote task={task} />}
      {(task.state === "open" || task.state === "setup-failed") && (
        <CheckBar task={task} output={snapshot.output.check} />
      )}
      {showChat ? (
        <ChatView sessionId={task.sessionId!} header={false} />
      ) : (
        <SetupPanel task={task} output={snapshot.output.setup} />
      )}
    </div>
  );
}

function ClosedNote({ task }: { task: Task }) {
  const branch = task.worktree?.branch;
  const landing = task.landing;
  return (
    <div
      role="status"
      className="flex flex-col gap-1 border-b px-4 py-2 text-sm text-muted-foreground"
    >
      {landing && (
        <p>
          Landed on {task.worktree?.baseBranch} as{" "}
          <span className="font-mono">{landing.commit.slice(0, 10)}</span>
          {landing.prUrl && (
            <>
              {" "}
              through{" "}
              <a
                href={landing.prUrl}
                target="_blank"
                rel="noreferrer"
                className="text-primary underline-offset-4 hover:underline"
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
        {task.worktree?.branchKept && branch ? (
          <>
            Closed. Its Worktree is removed; the branch <span className="font-mono">{branch}</span>{" "}
            is kept, because its work isn't in {task.worktree.baseBranch}.
          </>
        ) : (
          "Closed. Its Worktree and branch are removed."
        )}
      </p>
    </div>
  );
}

/** The Worktree's notes, the setup output, and what to do when setup failed. */
function SetupPanel({ task, output }: { task: Task; output: string }) {
  const retry = useMutation({
    ...orpc.task.retrySetup.mutationOptions(),
    onError: () => toast.error("Couldn't run setup again"),
  });
  const startAnyway = useMutation({
    ...orpc.task.startAnyway.mutationOptions(),
    onError: () => toast.error("Couldn't start the task"),
  });
  // Live output while setup runs; once it ends, the trimmed tail Loom kept.
  const shown = task.state === "setting-up" ? output : (task.setup?.output ?? output);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <p className="text-sm text-muted-foreground">{stageNote(task)}</p>
      {task.lastError && (
        <p role="alert" className="text-sm text-destructive">
          {task.lastError}
        </p>
      )}
      {task.state === "setup-failed" && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={retry.isPending}
            onClick={() => retry.mutate({ taskId: task.id })}
          >
            <RotateCcw />
            Run setup again
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={startAnyway.isPending}
            onClick={() => startAnyway.mutate({ taskId: task.id })}
          >
            <Play />
            Start anyway
          </Button>
        </div>
      )}
      {task.worktree && task.worktree.notes.length > 0 && (
        <ul
          aria-label="Worktree notes"
          className="flex flex-col gap-0.5 text-2xs text-muted-foreground"
        >
          {task.worktree.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {shown && <OutputLog label="Setup output" output={shown} />}
    </div>
  );
}

function stageNote(task: Task): string {
  switch (task.state) {
    case "creating":
      return "Making the Worktree from the base branch…";
    case "setting-up":
      return "Running the Project's setup command. The agent starts when it finishes.";
    case "setup-failed":
      return "Setup didn't finish. Run it again, or start the agent without it.";
    case "failed":
      return "The task couldn't start.";
    case "closing":
      return "Removing the Worktree…";
    default:
      return "";
  }
}

/** Close, with a second step when the Worktree holds uncommitted changes. */
function CloseTaskButton({ task }: { task: Task }) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const close = useMutation({
    ...orpc.task.close.mutationOptions(),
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
      toast.error(error instanceof Error ? error.message : "Couldn't close the task");
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={close.isPending || task.state === "creating"}
        onClick={() => close.mutate({ taskId: task.id })}
      >
        <X />
        {close.isPending ? "Closing…" : task.state === "closing" ? "Close again" : "Close"}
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
                Keep the task
              </Button>
            </DialogClose>
            <Button
              variant="destructive"
              disabled={close.isPending}
              onClick={() => close.mutate({ taskId: task.id, discard: true })}
            >
              Discard and close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
