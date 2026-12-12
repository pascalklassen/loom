// The workspace tree's local UI state (docs/decisions/frontend-state.md):
// which Projects it has folded, kept across the tree's remounts when the
// layout changes with the place, and which of its dialogs is open, so the
// palette can open them too.

import { create } from "zustand";

interface TreeState {
  /** Project ids whose Workspaces are hidden. */
  folded: readonly string[];
  toggle: (projectId: string) => void;
  /** Whether the Add a Project dialog shows. */
  adding: boolean;
  setAdding: (adding: boolean) => void;
  /** The Project whose New workspace dialog shows. */
  startingIn: string | null;
  setStartingIn: (projectId: string | null) => void;
}

export const useTreeStore = create<TreeState>()((set) => ({
  folded: [],
  toggle: (projectId) =>
    set((state) => ({
      folded: state.folded.includes(projectId)
        ? state.folded.filter((id) => id !== projectId)
        : [...state.folded, projectId],
    })),
  adding: false,
  setAdding: (adding) => set({ adding }),
  startingIn: null,
  setStartingIn: (startingIn) => set({ startingIn }),
}));
