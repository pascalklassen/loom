// What a quick note waits for before it can go into the day's note: a Project to keep the
// daily notes in, or their Database back from the Trash. Settling it saves the note.

import type { QuickNoteAsks } from "@loom/contract";
import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { useDailyNotes } from "../daily-notes/daily-notes-query.ts";
import { ProjectsToKeepThem, whichProject } from "../daily-notes/which-project.tsx";
import { restore, useRestoring } from "../trash/deleting.ts";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { entryTitle } from "../trash/trash-words.ts";

export function FirstSettle({
  asks,
  onSettled,
  takesFocus = true,
  heading: Heading = "h3",
}: {
  asks: Extract<QuickNoteAsks, "project" | "daily-notes">;
  onSettled: () => void;
  /** Save asked it, so it is where the person goes on, its answer the main action. Of a note from before it isn't. */
  takesFocus?: boolean;
  /** Under what heads the place it is asked in. */
  heading?: "h2" | "h3";
}) {
  const queryClient = useQueryClient();
  const trash = useTrash();
  const databaseId = useDailyNotes()?.databaseId;
  const entry = databaseId ? entryOfPage(trash, databaseId) : undefined;
  const restoring = useRestoring(entry?.id ?? "");
  const [picks, setPicks] = useState(asks === "project");
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const isShown = useRef(takesFocus);
  useEffect(() => {
    if (isShown.current) heading.current?.focus();
    isShown.current = true;
  }, [picks]);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 px-1">
      <div className="flex flex-col gap-1">
        <Heading
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="text-row font-medium text-strong outline-none"
        >
          {picks ? whichProject.question : "Your daily notes are in the Trash"}
        </Heading>
        <p className="text-row text-muted-foreground">
          {picks ? whichProject.note : "This one is saved once they have a place again."}
        </p>
      </div>
      {picks ? (
        <>
          {asks === "daily-notes" && (
            <p className="text-row text-muted-foreground">Your notes so far stay in the Trash.</p>
          )}
          <ProjectsToKeepThem onKept={onSettled} />
          {asks === "daily-notes" && (
            <Button
              type="button"
              variant="ghost"
              className="-ml-2.5 self-start touch:-ml-3.5"
              onClick={() => setPicks(false)}
            >
              Cancel
            </Button>
          )}
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          {entry && (
            <Button
              type="button"
              size="sm"
              variant={takesFocus ? "default" : "outline"}
              disabled={restoring}
              onClick={async () => {
                if (await restore(queryClient, entry.id)) onSettled();
              }}
            >
              Restore “{entryTitle(entry)}”
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => setPicks(true)}>
            Pick another Project
          </Button>
        </div>
      )}
    </section>
  );
}
