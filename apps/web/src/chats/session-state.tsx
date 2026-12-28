// A Session's state in words and as an icon, wherever a chat is listed or
// shown: its page, a Project's page, the Inbox.

import type { Session } from "@loom/contract";
import { StatusMark, StatusTag } from "@loom/ui/components/status";
import { cn } from "@loom/ui/lib/class-names";
import { CircleDot, PauseCircle } from "lucide-react";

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

/** A Session's state beside its title: a status on its colour, or quiet words. */
export function SessionStateTag({ session }: { session: Pick<Session, "state" | "lastTurn"> }) {
  if (session.state === "working" || session.state === "needs-you") {
    return <StatusTag status={session.state} />;
  }
  const failed = session.state === "idle" && session.lastTurn?.verdict === "failure";
  return (
    <span
      className={cn(
        "shrink-0 text-2xs whitespace-nowrap",
        failed ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {stateLabel(session)}
    </span>
  );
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
    case "needs-you":
      return <StatusMark status={session.state} className={className} />;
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
