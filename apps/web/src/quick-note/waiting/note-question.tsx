// Where a quick note goes whose place is gone, or was never picked: asked once Loom is
// there again, of one note at a time. The note waits on this device until it is answered,
// so "Later" loses nothing.

import { longDay } from "@loom/databases";
import { pageTitle, type QuickNoteAsks, type TaskDatabase } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { FirstSettle } from "../first-settle.tsx";
import { placeName } from "../quick-note-box.tsx";
import { taskDatabasesQuery } from "../task-databases-query.ts";
import type { WaitingNote } from "./kept-notes.ts";
import { placeNote, releaseNotes, useWaiting } from "./send-waiting.ts";
import { nameOfNote } from "./waiting-words.ts";

interface Asked {
  waiting: WaitingNote;
  asks: QuickNoteAsks;
}

/** The first one that Loom asks about, until the person puts that off. */
export function useAsked(): Asked | null {
  const { notes, held } = useWaiting();
  for (const waiting of notes) {
    const asks = held[waiting.note.id];
    if (asks && asks !== "refused" && asks !== "files-gone") return { waiting, asks };
  }
  return null;
}

export function NoteQuestion({
  asked: { waiting, asks },
  onLater,
  heading = "h3",
}: {
  asked: Asked;
  onLater: () => void;
  /** Under what heads the place it is asked in. */
  heading?: "h2" | "h3";
}) {
  const later = (
    <Button type="button" variant="ghost" size="sm" onClick={onLater}>
      Later
    </Button>
  );
  if (asks === "project" || asks === "daily-notes") {
    return (
      <div className="flex flex-col gap-3">
        <FirstSettle
          asks={asks}
          takesFocus={false}
          heading={heading}
          onSettled={() => releaseNotes((_id, why) => why === "project" || why === "daily-notes")}
        />
        <div className="-ml-2.5 px-1 touch:-ml-3.5">{later}</div>
      </div>
    );
  }
  return (
    <TaskQuestion
      key={waiting.note.id}
      waiting={waiting}
      asks={asks}
      later={later}
      heading={heading}
    />
  );
}

/** Its Database is gone, or has no due date any more. */
function TaskQuestion({
  waiting,
  asks,
  later,
  heading: Heading,
}: {
  waiting: WaitingNote;
  asks: Extract<QuickNoteAsks, "database" | "due-date">;
  later: React.ReactNode;
  heading: "h2" | "h3";
}) {
  const { task } = waiting.note;
  const known = useQuery(taskDatabasesQuery).data?.databases;
  const [picks, setPicks] = useState(asks === "database");
  const [isPlacing, setIsPlacing] = useState(false);
  const [isLost, setIsLost] = useState(false);
  const headingId = useId();
  const name = `“${waiting.database ?? "Its Database"}”`;
  // The one that asked takes none, whatever this window heard last.
  const others = known?.filter(({ id }) => id !== task?.databaseId) ?? [];
  const place = async (database: Pick<TaskDatabase, "id" | "title" | "hasDueDate"> | null) => {
    setIsPlacing(true);
    setIsLost(false);
    const due = database?.hasDueDate ? (task?.due ?? null) : null;
    await placeNote(waiting, database && { database, due }).catch(() => setIsLost(true));
    setIsPlacing(false);
  };
  const itself = task && { id: task.databaseId, title: waiting.database ?? "", hasDueDate: false };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 px-1">
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="text-row font-medium wrap-anywhere text-strong">
          Where does “{nameOfNote(waiting.note)}” go?
        </Heading>
        <p className="text-row wrap-anywhere text-muted-foreground">
          {asks === "database"
            ? `${name} takes no Tasks any more.`
            : `${name} has no due date any more, and this was due ${task?.due ? longDay(task.due) : "on a day"}.`}
        </p>
      </div>
      {picks ? (
        <ul aria-label="Places" className="-mx-2 flex flex-col">
          {others.map((database) => (
            <PlaceRow
              key={database.id}
              disabled={isPlacing}
              onPick={() => void place(database)}
              note={task?.due && !database.hasDueDate ? "without its due date" : null}
            >
              {placeName({ projectName: database.projectName, title: pageTitle(database) })}
            </PlaceRow>
          ))}
          <PlaceRow
            disabled={isPlacing}
            onPick={() => void place(null)}
            note={task?.due ? "without its due date" : null}
          >
            The note of its day
          </PlaceRow>
        </ul>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isPlacing}
            onClick={() => void place(itself)}
          >
            Leave the date out
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setPicks(true)}>
            Put it elsewhere
          </Button>
        </div>
      )}
      {isLost && (
        <p role="alert" className="text-row text-destructive">
          Couldn't change it on this device. It still waits here.
        </p>
      )}
      <div className="-ml-2.5 touch:-ml-3.5">{later}</div>
    </section>
  );
}

function PlaceRow({
  disabled,
  note,
  onPick,
  children,
}: {
  disabled: boolean;
  /** What it loses there. */
  note: string | null;
  onPick: () => void;
  children: string;
}) {
  return (
    <li>
      <button
        type="button"
        disabled={disabled}
        onClick={onPick}
        className="flex min-h-list-row w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-row font-medium text-strong outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
        {note && <span className="shrink-0 font-normal text-muted-foreground">{note}</span>}
      </button>
    </li>
  );
}
