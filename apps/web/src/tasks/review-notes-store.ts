// Review notes not yet sent (docs/decisions/frontend-state.md, "Local UI"):
// per task, kept while the person moves between files.

import type { ReviewNote } from "@loom/contract";
import { create } from "zustand";

export interface DraftNote extends ReviewNote {
  id: string;
}

interface ReviewNotesState {
  notes: Record<string, readonly DraftNote[]>;
  add(taskId: string, note: ReviewNote): void;
  remove(taskId: string, noteId: string): void;
  clear(taskId: string): void;
}

const none: readonly DraftNote[] = [];

export const useReviewNotesStore = create<ReviewNotesState>()((set) => ({
  notes: {},
  add: (taskId, note) =>
    set((state) => ({
      notes: {
        ...state.notes,
        [taskId]: [...(state.notes[taskId] ?? none), { ...note, id: crypto.randomUUID() }],
      },
    })),
  remove: (taskId, noteId) =>
    set((state) => ({
      notes: {
        ...state.notes,
        [taskId]: (state.notes[taskId] ?? none).filter((note) => note.id !== noteId),
      },
    })),
  clear: (taskId) =>
    set((state) => {
      const { [taskId]: _gone, ...notes } = state.notes;
      return { notes };
    }),
}));

/** A task's unsent notes, in the order they were written. */
export function useDraftNotes(taskId: string): readonly DraftNote[] {
  return useReviewNotesStore((state) => state.notes[taskId] ?? none);
}
