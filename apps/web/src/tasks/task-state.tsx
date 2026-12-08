// A task's state in words and as an icon. Once the Session exists, the
// Session's state says how the agent is doing (docs/decisions/tasks.md).

import type { Session, Task } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import {
  CircleCheck,
  CircleX,
  GitBranch,
  GitMerge,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import { SessionStateIcon, stateLabel } from "../chats/chat-view.tsx";

export function taskStateLabel(
  task: Pick<Task, "state"> & { landing?: Task["landing"] },
  session?: Session,
): string {
  switch (task.state) {
    case "creating":
      return "Making the Worktree";
    case "setting-up":
      return "Running setup";
    case "setup-failed":
      return "Setup failed";
    case "open":
      return session ? stateLabel(session) : "Starting";
    case "landing":
      return "Landing";
    case "closing":
      return "Closing";
    case "closed":
      return task.landing ? "Landed" : "Closed";
    case "failed":
      return "Couldn't start";
  }
}

export function TaskStateIcon({
  task,
  session,
  className,
}: {
  task: Pick<Task, "state"> & { landing?: Task["landing"] };
  session?: Session | undefined;
  className?: string;
}) {
  const label = taskStateLabel(task, session);
  const classes = cn("size-4 shrink-0", className);
  switch (task.state) {
    case "creating":
    case "setting-up":
    case "landing":
    case "closing":
      return <LoaderCircle aria-label={label} className={cn(classes, "animate-spin")} />;
    case "setup-failed":
      return <TriangleAlert aria-label={label} className={cn(classes, "text-destructive")} />;
    case "failed":
      return <CircleX aria-label={label} className={cn(classes, "text-destructive")} />;
    case "closed":
      return task.landing ? (
        <GitMerge aria-label={label} className={cn(classes, "text-muted-foreground")} />
      ) : (
        <CircleCheck aria-label={label} className={cn(classes, "text-muted-foreground")} />
      );
    case "open":
      return session ? (
        <SessionStateIcon session={session} className={className} />
      ) : (
        <GitBranch aria-label={label} className={cn(classes, "text-muted-foreground")} />
      );
  }
}
