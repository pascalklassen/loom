// The Inbox: every Session that waits on the person, across Projects, the one
// that began to last first, each with its open Waiting points to answer on the spot. Selecting one
// opens its chat. Below them, that the second copy of the backups is late.
// The installed app on a phone opens here.
//
// A Session answered here stays a few seconds with its card's outcome, so
// nothing moves under the person's thumb, then leaves the list.

import { t } from "@loom/language";
import { GlidingItems } from "@loom/ui/components/gliding";
import type { Session } from "@loom/contract";
import { Link } from "@tanstack/react-router";
import { touchSized } from "@loom/ui/lib/touch";
import { useEffect, useRef, useState } from "react";
import { ChatOf } from "../chats/all-projects.tsx";
import { SessionStateIcon, stateLabel } from "../chats/session-state.tsx";
import { usePlaceOfChat, useSessions } from "../chats/sessions-query.ts";
import { useChatSession, useTranscriptRow, useWaitingRows } from "../chats/transcript-store.ts";
import { openCards, WaitingCard } from "../chats/waiting-card.tsx";
import { useLateCopy } from "../backups/backups-query.ts";
import { LateCopyNotice } from "../backups/late-copy-notice.tsx";
import { useShowingSession } from "../presence/showing.ts";
import { chatLink } from "../shell/links.ts";
import { Page } from "../shell/page.tsx";
import { isUnfocused } from "../unfocused.ts";

/** How long a Session that stopped waiting stays listed. */
const lingerMs = 8_000;

export function InboxPage() {
  const sessions = useSessions();
  const lateCopy = useLateCopy() !== undefined;
  // Each Session seen waiting, by id, with when it began to: its place in the
  // list, which stays while it lingers.
  const [seen, setSeen] = useState<ReadonlyMap<string, number>>(() => new Map());

  // Remember every Session seen waiting, as state derived during render.
  const newlyWaiting = (sessions ?? []).filter(
    (session) => session.state === "needs-you" && !seen.has(session.id),
  );
  if (newlyWaiting.length > 0) {
    setSeen(
      new Map([...seen, ...newlyWaiting.map(({ id, updatedAt }) => [id, updatedAt] as const)]),
    );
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
      () => setSeen((current) => new Map([...current].filter(([id]) => !gone.has(id)))),
      lingerMs,
    );
    return () => clearTimeout(timer);
  }, [settled]);

  const since = (session: Session) => seen.get(session.id) ?? session.updatedAt;
  const listed = (sessions ?? [])
    .filter((session) => session.state === "needs-you" || seen.has(session.id))
    .toSorted((a, b) => since(b) - since(a));

  const title = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // The answered card's buttons go, and the focus with them: it passes to the next
  // thing that waits, or to the title. A touch screen stays where it is.
  const onAnswered = (card: HTMLElement | null) => {
    if (!(isUnfocused() || card?.contains(document.activeElement))) return;
    const others = openCards(list.current).filter((each) => each !== card);
    const next = others.find((each) => card && isBefore(card, each)) ?? others[0];
    (next ?? title.current)?.focus({ preventScroll: touchSized() });
  };

  return (
    <Page title={t("inbox.title")} titleRef={title}>
      {!sessions ? (
        <p aria-busy="true" className="text-row text-muted-foreground">
          {t("common.loading")}
        </p>
      ) : listed.length === 0 ? (
        !lateCopy && <p className="text-row text-muted-foreground">{t("inbox.empty")}</p>
      ) : (
        <GlidingItems>
          <ul ref={list} aria-label={t("inbox.waiting")} className="flex flex-col gap-3">
            {listed.map((session) => (
              <li key={session.id}>
                <WaitingSession session={session} onAnswered={onAnswered} />
              </li>
            ))}
          </ul>
        </GlidingItems>
      )}
      <LateCopyNotice />
    </Page>
  );
}

const isBefore = (one: Element, other: Element) =>
  (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

type OnAnswered = (card: HTMLElement | null) => void;

/** A Session's link to its chat, then the Waiting cards it has shown here. */
function WaitingSession({ session, onAnswered }: { session: Session; onAnswered: OnAnswered }) {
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
        <ChatOf projectId={session.projectId}>
          {rows.map((rowId) => (
            <OpenWaitingCard key={rowId} session={session} rowId={rowId} onAnswered={onAnswered} />
          ))}
        </ChatOf>
      </div>
    </article>
  );
}

/** Opens the Session's chat; Back returns to the Inbox. */
function ChatLink({ session }: { session: Session }) {
  const where = usePlaceOfChat()(session);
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
function OpenWaitingCard({
  session,
  rowId,
  onAnswered,
}: {
  session: Session;
  rowId: string;
  onAnswered: OnAnswered;
}) {
  const row = useTranscriptRow(session.id, rowId);
  const [shown, setShown] = useState(false);
  if (row?.kind !== "waiting") return null;
  const open = !row.answered && !row.withdrawn;
  if (open && !shown) setShown(true);
  if (!open && !shown) return null;
  // Named by its Session: the Inbox lists several.
  return (
    <WaitingCard sessionId={session.id} row={row} of={session.title} onAnswered={onAnswered} />
  );
}
