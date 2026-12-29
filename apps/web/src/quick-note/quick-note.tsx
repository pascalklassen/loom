// The Quick note box on Loom's own server.

import type { Page, QuickNoteAnswer, TaskDatabases } from "@loom/contract";
import { MutationObserver, useQuery, useQueryClient } from "@tanstack/react-query";
import { atOnce, useToday } from "../databases/database-query.ts";
import { addMade } from "../live/live-query.ts";
import { pagesQuery } from "../pages/pages-query.ts";
import { orpc } from "../rpc/client.ts";
import { QuickNoteBox } from "./quick-note-box.tsx";
import type { WriteQuickNote } from "./save-quick-note.ts";

export function QuickNote({
  onOpen,
  autoFocus = false,
}: {
  onOpen: (page: Page) => void;
  autoFocus?: boolean;
}) {
  const queryClient = useQueryClient();
  const places = useQuery(orpc.quickNote.taskDatabases.queryOptions());
  const write: WriteQuickNote = async (note) => {
    const writing = new MutationObserver(queryClient, orpc.quickNote.write.mutationOptions(atOnce));
    const answer = await writing.mutate(note);
    if (answer.outcome === "written" && answer.page) {
      addMade(queryClient, pagesQuery, answer.page);
    }
    const { task } = note;
    if (task) {
      queryClient.setQueryData(
        orpc.quickNote.taskDatabases.queryKey(),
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
      onOpen={onOpen}
      autoFocus={autoFocus}
    />
  );
}

/** Where Tasks can go, by what the server said of the last one. */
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
