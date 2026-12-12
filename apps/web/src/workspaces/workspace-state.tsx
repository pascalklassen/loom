// A workspace's state in words and as an icon. Once the Session exists, the
// Session's state says how the agent is doing (docs/decisions/workspaces.md).

import type { Session, Workspace } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import {
  CircleCheck,
  CircleX,
  GitBranch,
  GitMerge,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";

export function workspaceStateLabel(
  workspace: Pick<Workspace, "state"> & { landing?: Workspace["landing"] },
  session?: Session,
): string {
  switch (workspace.state) {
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
    case "close-failed":
      return "Close failed";
    case "closed":
      return workspace.landing ? "Landed" : "Closed";
    case "failed":
      return "Couldn't start";
  }
}

export function WorkspaceStateIcon({
  workspace,
  session,
  className,
}: {
  workspace: Pick<Workspace, "state"> & { landing?: Workspace["landing"] };
  session?: Session | undefined;
  className?: string;
}) {
  const label = workspaceStateLabel(workspace, session);
  const classes = cn("size-4 shrink-0", className);
  switch (workspace.state) {
    case "creating":
    case "setting-up":
    case "landing":
    case "closing":
      return <LoaderCircle aria-label={label} className={cn(classes, "animate-spin")} />;
    case "setup-failed":
    case "close-failed":
      return <TriangleAlert aria-label={label} className={cn(classes, "text-destructive")} />;
    case "failed":
      return <CircleX aria-label={label} className={cn(classes, "text-destructive")} />;
    case "closed":
      return workspace.landing ? (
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
