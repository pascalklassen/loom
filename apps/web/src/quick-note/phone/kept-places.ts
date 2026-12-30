// Where a Task can go, kept on this phone for while the computer is asleep: what each
// Database is called, its Project's name with it, and whether it has a due date. Nothing
// else, and only as long as this phone is signed in.

import { pageId, type TaskDatabases } from "@loom/contract";
import { z } from "zod";
import { create } from "zustand";
import { taskGoesTo, useQuickNote, type TaskPlaces } from "../quick-note-store.ts";

const storageName = "loom.quick-note.places";

const kept = z.object({
  databases: z.array(
    z.object({ id: pageId, title: z.string(), projectName: z.string(), hasDueDate: z.boolean() }),
  ),
  last: pageId.nullable(),
});

function read(): TaskPlaces | undefined {
  try {
    return kept.parse(JSON.parse(localStorage.getItem(storageName) ?? "null"));
  } catch {
    // Nothing yet, or from another Loom: the next answer says it anew.
    return undefined;
  }
}

/** Undefined until Loom has said it once. */
export const useKeptPlaces = create<{ places: TaskPlaces | undefined }>()(() => ({
  places: read(),
}));

function keep(places: TaskPlaces): void {
  useKeptPlaces.setState({ places });
  try {
    localStorage.setItem(storageName, JSON.stringify(places));
  } catch {
    // No room: this page knows them as long as it is open.
  }
}

/** What Loom says now takes the place of what was known. */
export const keepPlaces = ({ databases, last }: TaskDatabases): void =>
  keep({
    databases: databases.map(({ id, title, projectName, hasDueDate }) => ({
      id,
      title,
      projectName,
      hasDueDate,
    })),
    last,
  });

/** A Task goes there, so the next one does too. */
export function keepLast(databaseId: string): void {
  const { places } = useKeptPlaces.getState();
  if (places) keep({ ...places, last: databaseId });
}

/**
 * This phone isn't signed in any more. A Task that is being written keeps the Database it
 * would have gone to, by its id, which says nothing of what is in Loom.
 */
export function forgetPlaces(): void {
  const { places } = useKeptPlaces.getState();
  const { isTask, databaseId, due } = useQuickNote.getState();
  const database = places && isTask ? taskGoesTo(places, databaseId) : undefined;
  if (database) {
    useQuickNote.setState({ databaseId: database.id, due: database.hasDueDate ? due : null });
  }
  localStorage.removeItem(storageName);
  useKeptPlaces.setState({ places: undefined });
}
