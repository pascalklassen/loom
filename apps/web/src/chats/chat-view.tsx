// An open Chat: its header, its Transcript and its composer (plan step 4.5).
// The same view fills the main pane and the beside pane.

import type { Session } from "@loom/contract";
import { cn } from "@loom/ui/lib/class-names";
import { CircleAlert, CircleDot, LoaderCircle, PauseCircle } from "lucide-react";
import type { ReactNode } from "react";
import { useShowingSession } from "../presence/showing.ts";
import { ChatComposer } from "./composer.tsx";
import { TranscriptList } from "./transcript-list.tsx";
import { useChatSession, useTranscriptStatus } from "./transcript-store.ts";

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
      return <CircleAlert aria-label={label} className={cn(classes, "text-primary")} />;
    case "interrupted":
      return <PauseCircle aria-label={label} className={cn(classes, "text-muted-foreground")} />;
    case "idle":
      return (
        <CircleDot
          aria-label={label}
          className={cn(classes, label === "Failed" ? "text-destructive" : "text-muted-foreground")}
        />
      );
  }
}

export function ChatView({
  sessionId,
  actions,
  header = true,
}: {
  sessionId: string;
  actions?: ReactNode;
  /** False when the page has its own header, as a workspace's does. */
  header?: boolean;
}) {
  const session = useChatSession(sessionId);
  useShowingSession(sessionId);
  if (!session) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
      >
        Loading the Chat…
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {header && <ChatHeader sessionId={sessionId} actions={actions} />}
      <TranscriptList sessionId={sessionId} />
      <ChatComposer sessionId={sessionId} />
    </div>
  );
}

function ChatHeader({ sessionId, actions }: { sessionId: string; actions?: ReactNode }) {
  const session = useChatSession(sessionId);
  const status = useTranscriptStatus(sessionId);
  if (!session) return null;
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
      <SessionStateIcon session={session} />
      <h1 className="min-w-0 flex-1 truncate text-row font-medium">{session.title}</h1>
      <span
        data-testid="chat-state"
        className="shrink-0 text-2xs whitespace-nowrap text-muted-foreground"
      >
        {status === "reconnecting" ? "Reconnecting…" : stateLabel(session)}
      </span>
      {actions}
    </header>
  );
}
