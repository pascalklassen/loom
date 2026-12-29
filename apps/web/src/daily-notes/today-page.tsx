// "Today" while there is no note to open yet: it makes the note and goes on to it. The
// first time it asks which Project keeps them, and when their Database is in the Trash it
// says so, with the way back and the way to another one.

import { Button } from "@loom/ui/components/button";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { usePages } from "../pages/pages-query.ts";
import { useProjects } from "../projects/projects-query.ts";
import { whyFailed } from "../rpc/connection.ts";
import { homeLink, pageLink } from "../shell/links.ts";
import { Note } from "../shell/note.tsx";
import { Page } from "../shell/page.tsx";
import { InTheTrash } from "../trash/in-the-trash.tsx";
import { entryOfPage, useTrash } from "../trash/trash-query.ts";
import { useAfter } from "../use-after.ts";
import { todaysNote, useDailyNotes } from "./daily-notes-query.ts";
import { ProjectsToKeepThem, whichProject } from "./which-project.tsx";

export function TodayPage() {
  const projects = useProjects();
  const pages = usePages();
  const trash = useTrash();
  const notes = useDailyNotes();
  /** The Database in the Trash that the person wants another one for. */
  const [insteadOf, setInsteadOf] = useState<string | null>(null);
  if (!projects || !pages || !trash || !notes) return <Note busy>Loading…</Note>;
  const { databaseId } = notes;
  if (databaseId !== null && pages.some(({ id }) => id === databaseId)) return <OpensTheNote />;
  const entry = databaseId === null ? undefined : entryOfPage(trash, databaseId);
  // Its list hasn't heard of it yet.
  if (databaseId !== null && !entry) return <Note busy>Loading…</Note>;
  if (entry && (insteadOf !== databaseId || projects.length === 0)) {
    return (
      <InTheTrash
        entry={entry}
        pageId={databaseId!}
        others={
          projects.length > 0 && (
            <Button variant="outline" onClick={() => setInsteadOf(databaseId)}>
              Pick another Project
            </Button>
          )
        }
      />
    );
  }
  // Home asks for the first one.
  if (projects.length === 0) return <ToHome />;
  return (
    <Page title={whichProject.question} note={whichProject.note}>
      {entry && (
        <p className="text-row text-muted-foreground">Your notes so far stay in the Trash.</p>
      )}
      <ProjectsToKeepThem />
      {entry && (
        <Button
          variant="ghost"
          className="-ml-2.5 self-start touch:-ml-3.5"
          onClick={() => setInsteadOf(null)}
        >
          Cancel
        </Button>
      )}
    </Page>
  );
}

function ToHome() {
  const navigate = useNavigate();
  useEffect(() => void navigate({ ...homeLink, replace: true }), [navigate]);
  return null;
}

function OpensTheNote() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [tries, setTries] = useState(0);
  const [trouble, setTrouble] = useState<string | null>(null);
  const slow = useAfter(true, 200);
  useEffect(() => {
    let left = false;
    todaysNote(queryClient).then(
      // Whoever went elsewhere meanwhile isn't pulled back.
      (note) => void (note && !left && navigate({ ...pageLink(note), replace: true })),
      (error: unknown) => void (left || setTrouble(whyFailed(error))),
    );
    return () => {
      left = true;
    };
  }, [queryClient, navigate, tries]);
  if (trouble === null) return <div aria-busy>{slow && <Note>Opening today's note…</Note>}</div>;
  return (
    <Page title="Couldn't open today's note" note={trouble}>
      <Button
        variant="outline"
        className="self-start"
        onClick={() => {
          setTrouble(null);
          setTries(tries + 1);
        }}
      >
        Try again
      </Button>
    </Page>
  );
}
