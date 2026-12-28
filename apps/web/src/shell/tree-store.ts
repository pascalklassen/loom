// What the sidebar's tree knows only while it is used: the drag under way, and
// the row that holds its one Tab stop, and which rows the keyboard can move.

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
  /** The key of the row Tab lands on. */
  current: string | null;
  setCurrent: (key: string) => void;
  /** The rows that show and that the person can move, by key. */
  orders: ReadonlyMap<string, RowOrder>;
}

/** What moves a row one place among its like; undefined at that end. */
export interface RowOrder {
  up?: () => void;
  down?: () => void;
}

export const useTreeStore = create<TreeState>()((set) => ({
  dragging: null,
  dropAt: null,
  setDrag: (dragging) => set({ dragging, dropAt: null }),
  setDropAt: (dropAt) => set({ dropAt }),
  current: null,
  setCurrent: (current) => set({ current }),
  orders: new Map(),
}));

/** What moves the row that has the focus, for the keyboard's actions; null while none that can move has it. */
export function focusedRowOrder(): RowOrder | null {
  const key = (document.activeElement as HTMLElement | null)?.dataset?.["treeItem"];
  return (key && useTreeStore.getState().orders.get(key)) || null;
}
