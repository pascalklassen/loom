// Where a Task and a row can go, kept on this phone for while the computer is asleep: what
// each Database is called, its Project's name with it, whether it has a due date, and the
// Properties it asks for. Nothing else, and only as long as this phone is signed in.

import {
  rowDatabase,
  taskDatabase,
  taskDatabases,
  type Day,
  type QuickNote,
  type TaskDatabases,
} from "@loom/contract";
import { z } from "zod";
import { create } from "zustand";
import { goesInto, useQuickNote, type QuickPlaces } from "../quick-note-store.ts";
import { valuesOf } from "../row-values.ts";

const storageName = "loom.quick-note.places";

/** What of it this phone keeps: a Project's id is none of it. */
const { last } = taskDatabases.shape;
const kept = z.object({
  databases: z.array(taskDatabase.omit({ projectId: true })),
  last,
  /** Not there from before there were rows. */
  rows: z
    .object({ databases: z.array(rowDatabase.omit({ projectId: true })), last })
    .default({ databases: [], last: null }),
});

function read(): QuickPlaces | undefined {
  try {
    return kept.parse(JSON.parse(localStorage.getItem(storageName) ?? "null"));
  } catch {
    // Nothing yet, or from another Loom: the next answer says it anew.
    return undefined;
  }
}

/** Undefined until Loom has said it once. */
export const useKeptPlaces = create<{ places: QuickPlaces | undefined }>()(() => ({
  places: read(),
}));

function keep(places: QuickPlaces): void {
  useKeptPlaces.setState({ places });
  try {
    localStorage.setItem(storageName, JSON.stringify(places));
  } catch {
    // No room: this page knows them as long as it is open.
  }
}

/** What Loom says now takes the place of what was known. */
export const keepPlaces = (places: TaskDatabases): void => keep(kept.parse(places));

/** A Task or a row goes there, so the next one does too. */
export function keepLast({ task, row }: Pick<QuickNote, "task" | "row">): void {
  const { places } = useKeptPlaces.getState();
  if (!places) return;
  if (task) keep({ ...places, last: task.databaseId });
  if (row) keep({ ...places, rows: { ...places.rows, last: row.databaseId } });
}

/**
 * This phone isn't signed in any more. A Task or a row that is being written keeps the
 * Database it would have gone to, by its id, which says nothing of what is in Loom, and a
 * row what is in its fields.
 */
export function forgetPlaces(today: Day): void {
  const { places } = useKeptPlaces.getState();
  const { as, databaseId, due, rowDatabaseId, values } = useQuickNote.getState();
  const row = places && as === "row" ? goesInto(places.rows, rowDatabaseId) : undefined;
  if (row) {
    const its = valuesOf(values, row.asks, today).map((value) => [value.property, value]);
    useQuickNote.setState({ rowDatabaseId: row.id, values: Object.fromEntries(its) });
  }
  const database = places && as === "task" ? goesInto(places, databaseId) : undefined;
  if (database) {
    useQuickNote.setState({ databaseId: database.id, due: database.hasDueDate ? due : null });
  }
  localStorage.removeItem(storageName);
  useKeptPlaces.setState({ places: undefined });
}
