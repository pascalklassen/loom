// The Quick note box on Loom's own server.

import type { QuickNote as Note, QuickNoteAnswer, TaskDatabases } from "@loom/contract";
import { MutationObserver, useQuery, useQueryClient } from "@tanstack/react-query";
import { atOnce, useToday } from "../databases/database-query.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { QuickNoteBox, type QuickNoteBoxProps } from "./quick-note-box.tsx";
import type { WriteQuickNote } from "./save-quick-note.ts";
import { taskDatabasesQuery } from "./task-databases-query.ts";

export function QuickNote({
  autoFocus = false,
  ...box
}: Pick<QuickNoteBoxProps, "onOpen" | "autoFocus" | "fills">) {
  const queryClient = useQueryClient();
  const places = useQuery(taskDatabasesQuery);
  const write: WriteQuickNote = async (note) => {
    const writing = new MutationObserver(queryClient, orpc.quickNote.write.mutationOptions(atOnce));
    const answer = await writing.mutate(note);
    if (answer.outcome === "written" && answer.page) {
      addMade(queryClient, pagesQuery, answer.page);
    }
    queryClient.setQueryData(
      taskDatabasesQuery.queryKey,
      (known) => known && placesAfter(known, note, answer),
    );
    return answer;
  };
  return (
    <QuickNoteBox
      places={places.data}
      today={useToday()}
      write={write}
      autoFocus={autoFocus}
      {...box}
    />
  );
}

/** Where Tasks and rows can go, by what the server said of this one, before its own word of it. */
function placesAfter(
  known: TaskDatabases,
  { task, row }: Note,
  answer: QuickNoteAnswer,
): TaskDatabases {
  const id = (task ?? row)?.databaseId;
  if (id === undefined) return known;
  const isWritten = answer.outcome === "written";
  const without = <Database extends { id: string }>(databases: Database[]) =>
    databases.filter((each) => each.id !== id);
  if (row) {
    if (isWritten) return { ...known, rows: { ...known.rows, last: id } };
    if (answer.asks !== "database") return known;
    return { ...known, rows: { ...known.rows, databases: without(known.rows.databases) } };
  }
  if (isWritten) return { ...known, last: id };
  return {
    ...known,
    databases:
      answer.asks === "database"
        ? without(known.databases)
        : known.databases.map((each) => (each.id === id ? { ...each, hasDueDate: false } : each)),
  };
}
