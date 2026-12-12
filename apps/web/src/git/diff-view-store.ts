// How diff tabs show a change (plan step 8.9): which side of a file each tab
// shows, staged or unstaged, and whether diffs are side by side or one
// column. Local UI state (docs/decisions/frontend-state.md): a tab's params
// carry only its path, so its side lives here, by Workspace and path.

import type { DiffSide } from "@loom/contract";
import { create } from "zustand";
import { workspaceFileKey } from "../files/file-keys.ts";

interface DiffViewState {
  /** The side each diff tab shows, by `diffKey`; absent until chosen. */
  sides: Record<string, DiffSide>;
  /** Side by side, or one column: one choice for every diff. */
  sideBySide: boolean;
  setSide(workspaceId: string, path: string, side: DiffSide): void;
  setSideBySide(sideBySide: boolean): void;
}

export const useDiffView = create<DiffViewState>()((set) => ({
  sides: {},
  sideBySide: true,
  setSide: (workspaceId, path, side) =>
    set((state) => ({ sides: { ...state.sides, [diffKey(workspaceId, path)]: side } })),
  setSideBySide: (sideBySide) => set({ sideBySide }),
}));

/** A diff tab's key in `sides`: its Workspace and its file's path. */
export const diffKey = workspaceFileKey;
