// Where a quick note goes whose place is gone, or was never picked, and what becomes of
// what doesn't fit there: asked once Loom is
// there again, of one note at a time. The note waits on this device until it is answered,
// so "Later" loses nothing.

import { longDay } from "@loom/databases";
import { firstDay, pageTitle, type QuickNoteAsks, type TaskDatabase } from "@loom/contract";
import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { FirstSettle } from "../first-settle.tsx";
import { placeName, quoted } from "../quick-note-box.tsx";
import { misfitInWords } from "../row-values.ts";
import { taskDatabasesQuery } from "../task-databases-query.ts";
import type { WaitingNote } from "./kept-notes.ts";
import {
  placeNote,
  placeRow,
  putMisfitsIntoText,
  releaseNotes,
  takeBackNote,
  useWaiting,
} from "./send-waiting.ts";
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
      {t("common.later")}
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
  if (asks === "values" || (asks === "database" && waiting.note.row)) {
    const Question = asks === "values" ? MisfitQuestion : RowQuestion;
    return <Question key={waiting.note.id} {...{ waiting, later, heading }} />;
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
  const { isWorking: isPlacing, lost, run } = useWorkOnIt();
  const headingId = useId();
  const name = quoted(waiting.database);
  // The one that asked takes none, whatever this window heard last.
  const others = known?.filter(({ id }) => id !== task?.databaseId) ?? [];
  const place = (database: Pick<TaskDatabase, "id" | "title" | "hasDueDate"> | null) => {
    const due = database?.hasDueDate ? (task?.due ?? null) : null;
    return run(() => placeNote(waiting, database && { database, due }));
  };
  const itself = task && { id: task.databaseId, title: waiting.database ?? "", hasDueDate: false };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 px-1">
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="text-row font-medium wrap-anywhere text-strong">
          {t("quickNote.whereTo", { note: nameOfNote(waiting.note) })}
        </Heading>
        <p className="text-row wrap-anywhere text-muted-foreground">
          {asks === "database"
            ? t("quickNote.noTasks", { database: name })
            : task?.due
              ? t("quickNote.noDueDateFor", { database: name, day: longDay(firstDay(task.due)!) })
              : t("quickNote.noDueDateForIts", { database: name })}
        </p>
      </div>
      {picks ? (
        <ul aria-label={t("quickNote.places")} className="-mx-2 flex flex-col">
          {others.map((database) => (
            <PlaceRow
              key={database.id}
              disabled={isPlacing}
              onPick={() => void place(database)}
              note={task?.due && !database.hasDueDate ? t("quickNote.withoutDueDate") : null}
            >
              {placeName({ projectName: database.projectName, title: pageTitle(database) })}
            </PlaceRow>
          ))}
          <PlaceRow
            disabled={isPlacing}
            onPick={() => void place(null)}
            note={task?.due ? t("quickNote.withoutDueDate") : null}
          >
            {t("quickNote.noteOfItsDay")}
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
            {t("quickNote.leaveDateOut")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setPicks(true)}>
            {t("quickNote.putElsewhere")}
          </Button>
        </div>
      )}
      {lost}
      <div className="-ml-2.5 touch:-ml-3.5">{later}</div>
    </section>
  );
}

interface AskedOfRow {
  waiting: WaitingNote;
  later: React.ReactNode;
  heading: "h2" | "h3";
}

/** Does one thing with a note on this device at a time, and says when that couldn't be. */
function useWorkOnIt(): { isWorking: boolean; lost: React.ReactNode; run: Run } {
  const [isWorking, setIsWorking] = useState(false);
  const [isLost, setIsLost] = useState(false);
  const run: Run = async (work) => {
    setIsWorking(true);
    setIsLost(false);
    await work().catch(() => setIsLost(true));
    setIsWorking(false);
  };
  const lost = isLost && (
    <p role="alert" className="text-row text-destructive">
      {t("quickNote.changeLost")}
    </p>
  );
  return { isWorking, lost, run };
}
type Run = (work: () => Promise<void>) => Promise<void>;

/** Its Database is gone. */
function RowQuestion({ waiting, later, heading: Heading }: AskedOfRow) {
  const { row } = waiting.note;
  const known = useQuery(taskDatabasesQuery).data?.rows.databases;
  const { isWorking, lost, run } = useWorkOnIt();
  const headingId = useId();
  const others = known?.filter(({ id }) => id !== row?.databaseId) ?? [];
  const isFilledIn = row?.values.some(({ words }) => words.trim() !== "");
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 px-1">
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="text-row font-medium wrap-anywhere text-strong">
          {t("quickNote.whereTo", { note: nameOfNote(waiting.note) })}
        </Heading>
        <p className="text-row wrap-anywhere text-muted-foreground">
          {t(isFilledIn ? "quickNote.goneFilledIn" : "quickNote.gone", {
            database: quoted(waiting.database),
          })}
        </p>
      </div>
      <ul aria-label={t("quickNote.places")} className="-mx-2 flex flex-col">
        {[...others, null].map((database) => (
          <PlaceRow
            key={database?.id ?? "note"}
            disabled={isWorking}
            onPick={() => void run(() => placeRow(waiting, database))}
            note={null}
          >
            {database
              ? placeName({ projectName: database.projectName, title: pageTitle(database) })
              : t("quickNote.noteOfItsDay")}
          </PlaceRow>
        ))}
      </ul>
      {lost}
      <div className="-ml-2.5 touch:-ml-3.5">{later}</div>
    </section>
  );
}

/** Some of what it was to hold doesn't fit its Database any more. */
function MisfitQuestion({ waiting, later, heading: Heading }: AskedOfRow) {
  const { id } = waiting.note;
  const misfits = useWaiting(useShallow((state) => state.misfits[id] ?? []));
  const { isWorking, lost, run } = useWorkOnIt();
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 px-1">
      <div className="flex flex-col gap-1">
        <Heading id={headingId} className="text-row font-medium wrap-anywhere text-strong">
          {t("quickNote.notAllFits", { note: nameOfNote(waiting.note) })}
        </Heading>
        <p className="text-row wrap-anywhere text-muted-foreground">
          {t("quickNote.changedSince", { database: quoted(waiting.database) })}
        </p>
      </div>
      <ul className="flex flex-col gap-1.5">
        {misfits.map((misfit) => (
          <li key={misfit.property} className="flex flex-col text-row wrap-anywhere">
            <span className="text-foreground">{misfitInWords(misfit)}</span>
            <span className="text-muted-foreground">{misfit.why}</span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isWorking}
          onClick={() => void run(() => putMisfitsIntoText(waiting))}
        >
          {t("quickNote.putIntoText", { count: misfits.length })}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isWorking}
          onClick={() => void run(() => takeBackNote(id))}
        >
          {t("quickNote.backInBox")}
        </Button>
      </div>
      {lost}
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
