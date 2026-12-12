// "Needs you" (plan step 6.7): across every Project, the Sessions waiting on
// the person, each with its Waiting cards to answer on the spot, then the
// Sessions that are working. Newest first. It is the phone's main place: the
// installed app opens here.
//
// A Session answered here stays under "Waiting for you" with its card's
// outcome until the page is left, so nothing moves under the person's thumb.

import type { Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { SessionStateIcon, stateLabel } from "../chats/chat-view.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import { useChatSession, useTranscriptRow, useWaitingRows } from "../chats/transcript-store.ts";
import { WaitingCard } from "../chats/waiting-card.tsx";
import { useShowingSession } from "../presence/showing.ts";
import { useProjects } from "../projects/projects-query.ts";

export function NeedsYouView() {
  const sessions = useSessions();
  const [waitedHere, setWaitedHere] = useState<ReadonlySet<string>>(() => new Set());

  // Remember every Session seen waiting, as state derived during render.
  const newlyWaiting = (sessions ?? []).filter(
    (session) => session.state === "needs-you" && !waitedHere.has(session.id),
  );
  if (newlyWaiting.length > 0) {
    setWaitedHere(new Set([...waitedHere, ...newlyWaiting.map((session) => session.id)]));
  }

  if (!sessions) {
    return (
      <Page>
        <p aria-busy="true" className="text-row text-muted-foreground">
          Loading…
        </p>
      </Page>
    );
  }
  // A Session seen waiting stays, whatever its state now, with its outcome.
  const waiting = sessions.filter(
    (session) => session.state === "needs-you" || waitedHere.has(session.id),
  );
  const working = sessions.filter(
    (session) => session.state === "working" && !waitedHere.has(session.id),
  );

  return (
    <Page>
      {waiting.length === 0 && working.length === 0 && (
        <p className="text-row text-muted-foreground">
          Nothing needs you. Agents waiting on you or working show up here.
        </p>
      )}
      {waiting.length > 0 && (
        <section aria-labelledby="waiting-for-you" className="flex flex-col gap-3">
          <h2 id="waiting-for-you" className="text-row font-semibold">
            Waiting for you
          </h2>
          <ul className="flex flex-col gap-4">
            {waiting.map((session) => (
              <li key={session.id}>
                <WaitingSession session={session} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {working.length > 0 && (
        <section aria-labelledby="working" className="flex flex-col gap-3">
          <h2 id="working" className="text-row font-semibold">
            Working
          </h2>
          <ul className="flex flex-col divide-y rounded-lg border">
            {working.map((session) => (
              <li key={session.id}>
                <SessionLink session={session} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <div className="flex max-w-2xl flex-col gap-6 p-4 sm:p-6">
      <h1 className="text-xl font-semibold">Needs you</h1>
      {children}
    </div>
  );
}

/** A link to the Session's own place: its workspace's page, or its Chat. */
function SessionLink({ session }: { session: Session }) {
  const project = useProjects()?.find((candidate) => candidate.id === session.projectId);
  const where = project?.name ?? "";
  const classes =
    "flex min-h-11 items-center gap-2 px-3 py-2 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring";
  const body = (
    <>
      <SessionStateIcon session={session} />
      <span className="min-w-0 flex-1 truncate">{session.title}</span>
      <span className="shrink-0 text-2xs text-muted-foreground">
        {where}
        <span className="sr-only">, {stateLabel(session)}</span>
      </span>
    </>
  );
  return session.workspaceId ? (
    <Link
      to="/projects/$projectId/workspaces/$workspaceId"
      params={{ projectId: session.projectId, workspaceId: session.workspaceId }}
      className={classes}
    >
      {body}
    </Link>
  ) : (
    <Link
      to="/projects/$projectId/chats/$chatId"
      params={{ projectId: session.projectId, chatId: session.id }}
      className={classes}
    >
      {body}
    </Link>
  );
}

/** A Session's link, then the Waiting cards it has shown on this page. */
function WaitingSession({ session }: { session: Session }) {
  const loaded = useChatSession(session.id) !== undefined;
  useShowingSession(session.id);
  const rows = useWaitingRows(session.id);
  return (
    <article
      aria-label={session.title}
      aria-busy={!loaded}
      className="flex flex-col gap-2 overflow-hidden rounded-lg border"
    >
      <SessionLink session={session} />
      <div className="flex flex-col gap-2 px-3 pb-3 empty:hidden">
        {rows.map((rowId) => (
          <OpenWaitingCard key={rowId} sessionId={session.id} rowId={rowId} />
        ))}
      </div>
    </article>
  );
}

/**
 * A Waiting point that is open, or was while this page showed it; older,
 * settled ones belong to the Transcript.
 */
function OpenWaitingCard({ sessionId, rowId }: { sessionId: string; rowId: string }) {
  const row = useTranscriptRow(sessionId, rowId);
  const [shown, setShown] = useState(false);
  if (row?.kind !== "waiting") return null;
  const open = !row.answered && !row.withdrawn;
  if (open && !shown) setShown(true);
  if (!open && !shown) return null;
  return <WaitingCard sessionId={sessionId} row={row} />;
}
