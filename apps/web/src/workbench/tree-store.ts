// Which Projects the workspace tree has folded: local UI state
// (docs/decisions/frontend-state.md), kept across the tree's remounts when the
// layout changes with the place.

import { create } from "zustand";

interface TreeState {
  /** Project ids whose Workspaces are hidden. */
  folded: readonly string[];
  toggle: (projectId: string) => void;
}

export const useTreeStore = create<TreeState>()((set) => ({
  folded: [],
  toggle: (projectId) =>
    set((state) => ({
      folded: state.folded.includes(projectId)
        ? state.folded.filter((id) => id !== projectId)
        : [...state.folded, projectId],
    })),
}));
