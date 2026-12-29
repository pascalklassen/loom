// The quick notes that wait on this phone, under the box: how many, each by its first
// words, and what they wait for.

import { Button } from "@loom/ui/components/button";
import { LoaderCircle } from "lucide-react";
import { useId } from "react";
import { attachmentsOf } from "../../chats/context-chips.ts";
import { quickNoteKey, useComposerStore } from "../../chats/composer-store.ts";
import { useSending } from "../../attachments/sending.ts";
import { spinnerAfterMs, useAfter } from "../../use-after.ts";
import type { WaitingNote } from "./kept-notes.ts";
import {
  filesLeft,
  releaseNotes,
  sendWithoutGone,
  takeBackNote,
  useWaiting,
  type Held,
} from "./send-waiting.ts";
import { aboutNote, nameOfNote } from "./waiting-words.ts";

export function WaitingNotes({
  mayBeRemoved,
  onAnswer,
}: {
  /** The browser promises nothing: it may make room by removing them. */
  mayBeRemoved: boolean;
  /** Shows the question that was put off; undefined while it shows. */
  onAnswer: (() => void) | undefined;
}) {
  const { notes, sending, held, loom } = useWaiting();
  const areFilesSent = useSending(({ files }) =>
    notes.some(
      ({ note, isWritten }) => isWritten && note.files.some(({ id }) => isMoving(files[id])),
    ),
  );
  const isSending = useAfter(sending !== null || areFilesSent, spinnerAfterMs);
  const label = useId();
  // One that is sent in a moment needn't be said to wait.
  const isWaiting = useAfter(notes.length > 0, spinnerAfterMs);
  if (notes.length === 0 || !isWaiting) return null;
  const isOne = notes.length === 1;
  // Only files are left, of notes that are in Loom.
  const areWritten = notes.every(({ isWritten }) => isWritten);
  return (
    <section aria-labelledby={label} className="flex flex-col gap-1.5 px-1">
      <div role="status" className="flex flex-col gap-1">
        <h2 id={label} className="flex items-center gap-1.5 text-row font-medium text-strong">
          {isSending ? "Sending from this phone" : "Waiting on this phone"}: {notes.length}
          {isSending && <LoaderCircle aria-hidden className="size-3.5 animate-spin" />}
        </h2>
        {!isSending && loom !== "signed-out" && notes.some(({ note }) => !held[note.id]) && (
          <p className="text-row text-muted-foreground">
            {areWritten ? "The rest is" : isOne ? "It is" : "They are"} sent the next time Quick
            note or Loom is open while your computer is awake.
          </p>
        )}
        {!isSending && mayBeRemoved && (
          <p className="text-row text-muted-foreground">
            This browser may remove {isOne ? "it" : "them"} if the phone runs out of room.
          </p>
        )}
      </div>
      <ul className="flex flex-col divide-y">
        {notes.map((waiting) => (
          <Row
            key={waiting.note.id}
            waiting={waiting}
            held={held[waiting.note.id]}
            onAnswer={onAnswer}
          />
        ))}
      </ul>
    </section>
  );
}

const isMoving = (file: { waits: boolean; trouble: string | null } | undefined) =>
  file !== undefined && !file.waits && !file.trouble;

function Row({
  waiting,
  held,
  onAnswer,
}: {
  waiting: WaitingNote;
  held: Held | undefined;
  onAnswer: (() => void) | undefined;
}) {
  const { note, isWritten } = waiting;
  const name = nameOfNote(note);
  const left = filesLeft(note);
  const gone = note.files.filter((file) => !left.includes(file));
  const isEmpty = note.text.trim() === "" && left.length === 0;
  return (
    <li className="flex flex-col gap-1 py-2">
      <span className="truncate text-row text-foreground">{name}</span>
      <span className="text-2xs wrap-anywhere text-muted-foreground">
        {aboutNote(waiting, Date.now())}
        {isWritten && ", still on the way to its Page"}
      </span>
      {held === "refused" || held === "files-gone" ? (
        <>
          <p className="text-2xs wrap-anywhere text-muted-foreground">
            {held === "refused"
              ? "Loom didn't take it as it is. It stays here."
              : `${gone.map((file) => file.name).join(", ")} ${gone.length === 1 ? "is" : "are"} gone from this phone, and Loom doesn't have ${gone.length === 1 ? "it" : "them"}.`}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {held === "refused" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={`Try again to send “${name}”`}
                onClick={() => releaseNotes((id) => id === note.id)}
              >
                Try again
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={
                  isEmpty ? `Remove “${name}”` : `Send it without what is gone: “${name}”`
                }
                onClick={() => void sendWithoutGone(waiting)}
              >
                {isEmpty ? "Remove" : "Send it without"}
              </Button>
            )}
            {!isEmpty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Put “${name}” back in the box`}
                onClick={() => void putBack(waiting)}
              >
                Back in the box
              </Button>
            )}
          </div>
        </>
      ) : (
        held &&
        onAnswer && (
          <div className="flex pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onAnswer}>
              Pick its place
            </Button>
          </div>
        )
      )}
    </li>
  );
}

/** It is written on in the box, before what stands there, and is another note then. */
async function putBack(waiting: WaitingNote): Promise<void> {
  const { note } = waiting;
  const { restore, chips } = useComposerStore.getState();
  const there = new Set(attachmentsOf(chips[quickNoteKey] ?? []).map(({ id }) => id));
  restore(quickNoteKey, {
    words: note.text,
    chips: filesLeft(note)
      .filter(({ id }) => !there.has(id))
      .map((file) => ({ kind: "attachment", ...file })),
  });
  await takeBackNote(waiting);
}
