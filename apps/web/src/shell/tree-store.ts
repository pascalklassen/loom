// What the sidebar's trees know only while it is used: the drag under way, and
// the row that holds each one's Tab stop.

import { create } from "zustand";

/** Where a drop would put the dragged row: just before or after this one. */
export interface TreeDropAt {
  key: string;
  edge: "before" | "after";
}

/** The row being dragged; it moves only among the rows of its own group. */
export interface TreeDrag {
  key: string;
  group: string;
}

interface TreeState {
  dragging: TreeDrag | null;
  dropAt: TreeDropAt | null;
  setDrag: (dragging: TreeDrag | null) => void;
  setDropAt: (dropAt: TreeDropAt | null) => void;
  /** The key of the row Tab lands on, by the tree's label. */
  current: Readonly<Record<string, string>>;
  setCurrent: (tree: string, key: string) => void;
}

export const useTreeStore = create<TreeState>()((set) => ({
  dragging: null,
  dropAt: null,
  setDrag: (dragging) => set({ dragging, dropAt: null }),
  setDropAt: (dropAt) => set({ dropAt }),
  current: {},
  setCurrent: (tree, key) => set((state) => ({ current: { ...state.current, [tree]: key } })),
}));
