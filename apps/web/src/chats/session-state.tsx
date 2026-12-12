// A Session's state in words and as an icon, wherever a thread is listed or
// shown: the Agent panel, the workspace tree, the Needs-you inbox.

import type { Session } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { CircleAlert, CircleDot, LoaderCircle, PauseCircle } from "lucide-react";

/** A Session's state in words, with the last turn's verdict when it matters. */
export function stateLabel(session: Pick<Session, "state" | "lastTurn">): string {
  switch (session.state) {
    case "working":
      return "Working";
    case "needs-you":
      return "Needs you";
    case "interrupted":
      return "Interrupted";
    case "idle":
      return session.lastTurn?.verdict === "failure" ? "Failed" : "Idle";
  }
}

export function SessionStateIcon({
  session,
  className,
}: {
  session: Pick<Session, "state" | "lastTurn">;
  className?: string;
}) {
  const label = stateLabel(session);
  const classes = cn("size-4 shrink-0", className);
  switch (session.state) {
    case "working":
      return <LoaderCircle aria-label={label} className={cn(classes, "animate-spin")} />;
    case "needs-you":
      return <CircleAlert aria-label={label} className={cn(classes, "text-link")} />;
    case "interrupted":
      return <PauseCircle aria-label={label} className={cn(classes, "text-muted-foreground")} />;
    case "idle":
      return (
        <CircleDot
          aria-label={label}
          className={cn(
            classes,
            session.lastTurn?.verdict === "failure" ? "text-destructive" : "text-muted-foreground",
          )}
        />
      );
  }
}
