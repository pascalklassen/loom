// An open chat: a Session's Transcript, live, its open Waiting points, and the
// composer under them, or how it ended once its Workspace is over. The page puts
// its own header above it.
// An open Waiting point's card sits above the composer, out of the scrolling
// Transcript, so nothing the Transcript draws can move it while the person
// answers.

import { workspaceStateFacts } from "@loom/contract";
import { t } from "@loom/language";
import { touchSized } from "@loom/ui/lib/touch";
import { FindBar } from "../find/find-bar.tsx";
import { useFind } from "../find/use-find.ts";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { useShowingSession } from "../presence/showing.ts";
import { isUnfocused } from "../unfocused.ts";
import { EndedNote } from "../workspaces/ended-note.tsx";
import { useWorkspace } from "../workspaces/workspaces-query.ts";
import { ChatOf } from "./all-projects.tsx";
import { ChatColumn } from "./chat-column.tsx";
import { CheckoutContext } from "./checkout-path.ts";
import { ChatComposer } from "./composer.tsx";
import { SourceChanged } from "./source-changed.tsx";
import { TranscriptList, type TranscriptListHandle } from "./transcript-list.tsx";
import { useChatSession, useTranscriptRow, useWaitingRows } from "./transcript-store.ts";
import { WaitingCard } from "./waiting-card.tsx";

export function ThreadView({
  sessionId,
  checkout,
  header,
  bar,
  autoFocus,
}: {
  sessionId: string;
  /** The folder the chat works in; files its tool calls name open in its Code. */
  checkout: string | null;
  header?: ReactNode;
  /** Sits on the message box: a Workspace's changes, its Check and Land. */
  bar?: ReactNode;
  /** The message box takes the focus as the chat shows. */
  autoFocus?: boolean;
}) {
  const session = useChatSession(sessionId);
  const workspace = useWorkspace(session?.workspaceId ?? "");
  const [chat, setChat] = useState<HTMLElement | null>(null);
  const transcript = useRef<TranscriptListHandle>(null);
  const cards = useRef<HTMLDivElement>(null);
  const find = useFind(chat, () => transcript.current?.toFind(cards.current!) ?? null);
  // The person sees this chat's Waiting points: no push for them meanwhile.
  useShowingSession(sessionId);
  if (!session) {
    return (
      <div
        aria-busy="true"
        className="flex flex-1 items-center justify-center p-6 text-row text-muted-foreground"
      >
        {t("chats.loading")}
      </div>
    );
  }
  return (
    <ChatOf projectId={session.projectId}>
      <CheckoutContext value={checkout}>
        <div
          ref={setChat}
          className="flex h-full min-h-0 flex-1 flex-col"
          onKeyDown={find.onKeyDown}
        >
          {header}
          <FindBar find={find} />
          <TranscriptList ref={transcript} sessionId={sessionId} />
          <OpenWaitingPoints ref={cards} sessionId={sessionId} chat={chat} />
          {workspace && workspaceStateFacts[workspace.state].ended ? (
            <EndedNote workspace={workspace} />
          ) : (
            <>
              <SourceChanged session={session} workspace={workspace} />
              <ChatComposer sessionId={sessionId} bar={bar} autoFocus={autoFocus} />
            </>
          )}
        </div>
      </CheckoutContext>
    </ChatOf>
  );
}

/** The chat's open Waiting points, each as its card; nothing when none is open. */
function OpenWaitingPoints({
  ref,
  sessionId,
  chat,
}: {
  ref: Ref<HTMLDivElement>;
  sessionId: string;
  chat: HTMLElement | null;
}) {
  const rows = useWaitingRows(sessionId);
  // The answered card goes, and the focus with it: it passes to the message box,
  // unless that would bring up a touch screen's keyboard.
  const onAnswered = (card: HTMLElement | null) => {
    if (touchSized() || !(isUnfocused() || card?.contains(document.activeElement))) return;
    chat?.querySelector<HTMLElement>("[data-slot=message-box] [role=textbox]")?.focus();
  };
  return (
    <ChatColumn
      ref={ref}
      className="flex max-h-3/5 flex-col gap-2 overflow-y-auto pb-2 empty:hidden"
    >
      {rows.map((rowId) => (
        <OpenWaitingPoint key={rowId} sessionId={sessionId} rowId={rowId} onAnswered={onAnswered} />
      ))}
    </ChatColumn>
  );
}

function OpenWaitingPoint({
  sessionId,
  rowId,
  onAnswered,
}: {
  sessionId: string;
  rowId: string;
  onAnswered: (card: HTMLElement | null) => void;
}) {
  const row = useTranscriptRow(sessionId, rowId);
  if (row?.kind !== "waiting" || row.answered || row.withdrawn) return null;
  return <WaitingCard sessionId={sessionId} row={row} onAnswered={onAnswered} />;
}
