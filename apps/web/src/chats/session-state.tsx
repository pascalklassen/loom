// A Session's state in words and as an icon, wherever a chat is listed or
// shown: its page, a Project's page, the Inbox.

import type { Session } from "@loom/contract";
import { t } from "@loom/language";
import { StatusMark, StatusTag } from "@loom/ui/components/status";
import { cn } from "@loom/ui/lib/class-names";
import { CircleDot, PauseCircle } from "lucide-react";

/** A Session's state in words, with the last turn's verdict when it matters. */
export function stateLabel(session: Pick<Session, "state" | "lastTurn">): string {
  switch (session.state) {
    case "working":
      return t("chats.state.working");
    case "needs-you":
      return t("chats.state.needsYou");
    case "interrupted":
      return t("chats.state.interrupted");
    case "idle":
      return session.lastTurn?.verdict === "failure"
        ? t("chats.state.failed")
        : t("chats.state.idle");
  }
}

/** A Session's state beside its title. */
export function SessionStateTag({ session }: { session: Pick<Session, "state" | "lastTurn"> }) {
  if (session.state === "working" || session.state === "needs-you") {
    return <StatusTag status={session.state} />;
  }
  const failed = session.state === "idle" && session.lastTurn?.verdict === "failure";
  return <StatusTag status={failed ? "failed" : "quiet"}>{stateLabel(session)}</StatusTag>;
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
