// One thread in the Agent panel (plan step 8.4): a Session's Transcript, live,
// and the composer under it. The panel puts its own header above it.

import type { ReactNode } from "react";
import { useShowingSession } from "../presence/showing.ts";
import { CheckoutContext } from "./checkout-path.ts";
import { ChatComposer } from "./composer.tsx";
import { TranscriptList } from "./transcript-list.tsx";
import { useChatSession } from "./transcript-store.ts";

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
        <ChatComposer sessionId={sessionId} />
      </div>
    </CheckoutContext>
  );
}
