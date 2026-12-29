// The Quick note box on Loom's own server.

import type { QuickNoteAnswer, TaskDatabases } from "@loom/contract";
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
    const { task } = note;
    if (task) {
      queryClient.setQueryData(
        taskDatabasesQuery.queryKey,
        (known) => known && afterATask(known, task.databaseId, answer),
      );
    }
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

/** Where Tasks can go, by what the server said of the last one, before its own word of it. */
function afterATask(
  { databases, last }: TaskDatabases,
  databaseId: string,
  answer: QuickNoteAnswer,
): TaskDatabases {
  if (answer.outcome === "written") return { databases, last: databaseId };
  return {
    databases:
      answer.asks === "database"
        ? databases.filter(({ id }) => id !== databaseId)
        : databases.map((each) => (each.id === databaseId ? { ...each, hasDueDate: false } : each)),
    last,
  };
}
