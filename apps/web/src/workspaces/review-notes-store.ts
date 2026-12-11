// Review notes not yet sent (docs/decisions/frontend-state.md, "Local UI"):
// per workspace, kept while the person moves between files.

import type { ReviewNote } from "@loom/contract";
import { create } from "zustand";

export interface DraftNote extends ReviewNote {
  id: string;
}

interface ReviewNotesState {
  notes: Record<string, readonly DraftNote[]>;
  add(workspaceId: string, note: ReviewNote): void;
  remove(workspaceId: string, noteId: string): void;
  clear(workspaceId: string): void;
}

const none: readonly DraftNote[] = [];

export const useReviewNotesStore = create<ReviewNotesState>()((set) => ({
  notes: {},
  add: (workspaceId, note) =>
    set((state) => ({
      notes: {
        ...state.notes,
        [workspaceId]: [
          ...(state.notes[workspaceId] ?? none),
          { ...note, id: crypto.randomUUID() },
        ],
      },
    })),
  remove: (workspaceId, noteId) =>
    set((state) => ({
      notes: {
        ...state.notes,
        [workspaceId]: (state.notes[workspaceId] ?? none).filter((note) => note.id !== noteId),
      },
    })),
  clear: (workspaceId) =>
    set((state) => {
      const { [workspaceId]: _gone, ...notes } = state.notes;
      return { notes };
    }),
}));

/** A workspace's unsent notes, in the order they were written. */
export function useDraftNotes(workspaceId: string): readonly DraftNote[] {
  return useReviewNotesStore((state) => state.notes[workspaceId] ?? none);
}
