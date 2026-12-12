// One thread in the Agent panel (plan step 8.4): a Session's Transcript, live,
// its open Waiting points, and the composer under them. The panel puts its own
// header above it. An open Waiting point's card sits above the composer, out of
// the scrolling Transcript, so nothing the Transcript draws can move it while
// the person answers (docs/decisions/ui-and-editor.md, Agent panel).

import type { ReactNode } from "react";
import { useShowingSession } from "../presence/showing.ts";
import { CheckoutContext } from "./checkout-path.ts";
import { ChatComposer } from "./composer.tsx";
import { TranscriptList } from "./transcript-list.tsx";
import { useChatSession, useTranscriptRow, useWaitingRows } from "./transcript-store.ts";
import { WaitingCard } from "./waiting-card.tsx";

export function ThreadView({
  sessionId,
  checkout,
  header,
}: {
  sessionId: string;
  /** The folder the thread works in; files its tool calls name open as tabs from it. */
  checkout: string | null;
  header?: ReactNode;
}) {
  const session = useChatSession(sessionId);
  // The person sees this thread's Waiting points: no push for them meanwhile.
  useShowingSession(sessionId);
  if (!session) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-row text-muted-foreground"
      >
        Loading the thread…
      </div>
    );
  }
  return (
    <CheckoutContext value={checkout}>
      <div className="flex h-full min-h-0 flex-1 flex-col">
        {header}
        <TranscriptList sessionId={sessionId} />
        <OpenWaitingPoints sessionId={sessionId} />
        <ChatComposer sessionId={sessionId} />
      </div>
    </CheckoutContext>
  );
}

/** The thread's open Waiting points, each as its card; nothing when none is open. */
function OpenWaitingPoints({ sessionId }: { sessionId: string }) {
  const rows = useWaitingRows(sessionId);
  return (
    <div className="flex max-h-[60%] shrink-0 flex-col gap-2 overflow-y-auto px-4 pb-2 empty:hidden">
      {rows.map((rowId) => (
        <OpenWaitingPoint key={rowId} sessionId={sessionId} rowId={rowId} />
      ))}
    </div>
  );
}

function OpenWaitingPoint({ sessionId, rowId }: { sessionId: string; rowId: string }) {
  const row = useTranscriptRow(sessionId, rowId);
  if (row?.kind !== "waiting" || row.answered || row.withdrawn) return null;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <WaitingCard sessionId={sessionId} row={row} />
    </div>
  );
}
