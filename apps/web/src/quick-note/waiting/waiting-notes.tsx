// The quick notes that wait on this phone, under the box: how many, each by its first
// words, and what they wait for.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { LoaderCircle } from "lucide-react";
import { useId, useState } from "react";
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
  const count = notes.length;
  // Only files are left, of notes that are in Loom.
  const areWritten = notes.every(({ isWritten }) => isWritten);
  return (
    <section aria-labelledby={label} className="flex flex-col gap-1.5 px-1">
      <div role="status" className="flex flex-col gap-1">
        <h2 id={label} className="flex items-center gap-1.5 text-row font-medium text-strong">
          {t(isSending ? "quickNote.sendingNow" : "quickNote.waitingNow", { many: count })}
          {isSending && <LoaderCircle aria-hidden className="size-3.5 animate-spin" />}
        </h2>
        {!isSending && loom !== "signed-out" && notes.some(({ note }) => !held[note.id]) && (
          <p className="text-row text-muted-foreground">
            {areWritten ? t("quickNote.restSentLater") : t("quickNote.sentLater", { count })}
          </p>
        )}
        {!isSending && mayBeRemoved && (
          <p className="text-row text-muted-foreground">{t("quickNote.mayBeRemoved", { count })}</p>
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
  const about = aboutNote(waiting, Date.now());
  const left = filesLeft(note);
  const gone = note.files.filter((file) => !left.includes(file));
  /** While it is under way, that takes until its answer is there. */
  const [isTaken, setIsTaken] = useState(false);
  const takeBack = async () => {
    setIsTaken(true);
    await takeBackNote(note.id);
    setIsTaken(false);
  };
  const isEmpty = note.text.trim() === "" && left.length === 0;
  return (
    <li className="flex flex-col gap-1 py-2">
      <span className="truncate text-row text-foreground">{name}</span>
      <span className="text-2xs wrap-anywhere text-muted-foreground">
        {isWritten ? t("quickNote.stillOnTheWay", { about }) : about}
      </span>
      {held === "refused" || held === "files-gone" ? (
        <>
          <p className="text-2xs wrap-anywhere text-muted-foreground">
            {held === "refused"
              ? t("quickNote.refused")
              : t("quickNote.filesGone", {
                  count: gone.length,
                  files: gone.map((file) => file.name).join(", "),
                })}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {held === "refused" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t("quickNote.trySending", { note: name })}
                onClick={() => releaseNotes((id) => id === note.id)}
              >
                {t("common.tryAgain")}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={t(isEmpty ? "quickNote.removeNamed" : "quickNote.sendWithoutNamed", {
                  note: name,
                })}
                onClick={() => void sendWithoutGone(waiting)}
              >
                {t(isEmpty ? "common.remove" : "quickNote.sendWithout")}
              </Button>
            )}
            {!isEmpty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("quickNote.putBackNamed", { note: name })}
                disabled={isTaken}
                onClick={() => void takeBack()}
              >
                {t("quickNote.backInBox")}
              </Button>
            )}
          </div>
        </>
      ) : (
        held &&
        onAnswer && (
          <div className="flex pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onAnswer}>
              {t(held === "values" ? "quickNote.lookAtIt" : "quickNote.pickItsPlace")}
            </Button>
          </div>
        )
      )}
    </li>
  );
}
