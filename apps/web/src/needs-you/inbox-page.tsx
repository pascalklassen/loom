// The Inbox: every Session that waits on the person, across Projects, newest
// first, each with its open Waiting points to answer on the spot. Selecting one
// opens its chat. The installed app on a phone opens here.
//
// A Session answered here stays a few seconds with its card's outcome, so
// nothing moves under the person's thumb, then leaves the list.

import type { Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";
import { useSessions } from "../chats/sessions-query.ts";
import { useChatSession, useTranscriptRow, useWaitingRows } from "../chats/transcript-store.ts";
import { WaitingCard } from "../chats/waiting-card.tsx";
import { useShowingSession } from "../presence/showing.ts";
import { useProjects } from "../projects/projects-query.ts";
import { chatLink } from "../shell/links.ts";
import { Page } from "../shell/page.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";

/** How long a Session that stopped waiting stays listed. */
const lingerMs = 8_000;

export function InboxPage() {
  const sessions = useSessions();
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());

  // Remember every Session seen waiting, as state derived during render.
  const newlyWaiting = (sessions ?? []).filter(
    (session) => session.state === "needs-you" && !seen.has(session.id),
  );
  if (newlyWaiting.length > 0) {
    setSeen(new Set([...seen, ...newlyWaiting.map((session) => session.id)]));
  }

  // Those that no longer wait leave a moment later.
  const settled = (sessions ?? [])
    .filter((session) => session.state !== "needs-you" && seen.has(session.id))
    .map((session) => session.id)
    .join(" ");
  useEffect(() => {
    if (!settled) return;
    const gone = new Set(settled.split(" "));
    const timer = setTimeout(
      () => setSeen((current) => new Set([...current].filter((id) => !gone.has(id)))),
      lingerMs,
    );
    return () => clearTimeout(timer);
  }, [settled]);

  const listed = (sessions ?? []).filter(
    (session) => session.state === "needs-you" || seen.has(session.id),
  );

  return (
    <Page title="Inbox">
      {!sessions ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          Loading…
        </p>
      ) : listed.length === 0 ? (
        <p className="text-row text-muted-foreground">
          Nothing needs you. An agent waiting on your answer shows up here.
        </p>
      ) : (
        <ul aria-label="Waiting for you" className="flex flex-col gap-3">
          {listed.map((session) => (
            <li key={session.id}>
              <WaitingSession session={session} />
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

/** A Session's link to its chat, then the Waiting cards it has shown here. */
function WaitingSession({ session }: { session: Session }) {
  const loaded = useChatSession(session.id) !== undefined;
  useShowingSession(session.id);
  const rows = useWaitingRows(session.id);
  return (
    <article
      aria-label={session.title}
      aria-busy={!loaded}
      className="flex flex-col gap-2 overflow-hidden rounded-xl shadow-card"
    >
      <ChatLink session={session} />
      <div className="flex flex-col gap-2 px-3 pb-3 empty:hidden">
        {rows.map((rowId) => (
          <OpenWaitingCard key={rowId} session={session} rowId={rowId} />
        ))}
      </div>
    </article>
  );
}

/** Opens the Session's chat; Back returns to the Inbox. */
function ChatLink({ session }: { session: Session }) {
  const project = useProjects()?.find((candidate) => candidate.id === session.projectId);
  const workspace = useWorkspace(session.workspaceId ?? "");
  const where = [project?.name, workspace?.title].filter(Boolean).join(" › ");
  return (
    <Link
      {...chatLink(session)}
      className="flex min-h-11 items-center gap-2 px-3 py-2 text-row outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
    >
      <SessionStateIcon session={session} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-strong">{session.title}</span>
        {where && <span className="truncate text-2xs text-muted-foreground">{where}</span>}
      </span>
      <span className="sr-only">, {stateLabel(session)}</span>
    </Link>
  );
}

/**
 * A Waiting point that is open, or was while the inbox showed it; older,
 * settled ones belong to the Transcript.
 */
function OpenWaitingCard({ session, rowId }: { session: Session; rowId: string }) {
  const row = useTranscriptRow(session.id, rowId);
  const [shown, setShown] = useState(false);
  if (row?.kind !== "waiting") return null;
  const open = !row.answered && !row.withdrawn;
  if (open && !shown) setShown(true);
  if (!open && !shown) return null;
  // Named by its Session: the Inbox lists several.
  return <WaitingCard sessionId={session.id} row={row} of={session.title} />;
}
