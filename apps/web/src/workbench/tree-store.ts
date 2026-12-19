// The workspace tree's local UI state: which Projects it has folded and which
// Closed groups are open, kept across the tree's remounts when the layout
// changes with the place; which of its dialogs is open, so the palette can open
// them too; the drag under way; and the item that holds the tree's one Tab stop.

import { create } from "zustand";

/** What is being dragged in the tree. */
export type TreeDrag =
  | { kind: "project"; id: string }
  | { kind: "workspace"; id: string; projectId: string };

/** Where a drop would put it: just before or after the item with this id. */
export interface TreeDropAt {
  id: string;
  edge: "before" | "after";
}

interface TreeState {
  /** Project ids whose Workspaces are hidden. */
  folded: readonly string[];
  toggle: (projectId: string) => void;
  setFolded: (projectIds: readonly string[]) => void;
  /** Project ids whose Closed group is open. */
  closedOpen: readonly string[];
  toggleClosed: (projectId: string) => void;
  /** Whether the Add a Project dialog shows. */
  adding: boolean;
  setAdding: (adding: boolean) => void;
  /** The Project whose New workspace dialog shows. */
  startingIn: string | null;
  setStartingIn: (projectId: string | null) => void;
  dragging: TreeDrag | null;
  dropAt: TreeDropAt | null;
  setDrag: (dragging: TreeDrag | null, dropAt?: TreeDropAt | null) => void;
  setDropAt: (dropAt: TreeDropAt | null) => void;
  /** The `data-tree-item` key of the item Tab lands on. */
  current: string | null;
  setCurrent: (key: string) => void;
}

const toggled = (ids: readonly string[], id: string) =>
  ids.includes(id) ? ids.filter((each) => each !== id) : [...ids, id];

export const useTreeStore = create<TreeState>()((set) => ({
  folded: [],
  toggle: (projectId) => set((state) => ({ folded: toggled(state.folded, projectId) })),
  setFolded: (folded) => set({ folded }),
  closedOpen: [],
  toggleClosed: (projectId) =>
    set((state) => ({ closedOpen: toggled(state.closedOpen, projectId) })),
  adding: false,
  setAdding: (adding) => set({ adding }),
  startingIn: null,
  setStartingIn: (startingIn) => set({ startingIn }),
  dragging: null,
  dropAt: null,
  setDrag: (dragging, dropAt = null) => set({ dragging, dropAt }),
  setDropAt: (dropAt) => set({ dropAt }),
  current: null,
  setCurrent: (current) => set({ current }),
}));
