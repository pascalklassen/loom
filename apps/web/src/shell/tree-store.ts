// What the sidebar's trees know only while they are used: the row that
// holds each one's Tab stop, and which rows the keyboard can move.

import { create } from "zustand";

/** Where a drop would put the dragged row: just before or after another, or into what that is. */
export type DropSpot = "before" | "after" | "into";

interface TreeState {
  /** The key of the row Tab lands on, by the tree's label. */
  current: Readonly<Record<string, string>>;
  setCurrent: (tree: string, key: string) => void;
  /** The rows that show and that the person can move, by the tree's label and their key. */
  orders: Readonly<Record<string, ReadonlyMap<string, RowOrder>>>;
  setOrders: (tree: string, orders: ReadonlyMap<string, RowOrder>) => void;
}

/** What moves a row: one place among its like, undefined at that end, or to a place the person picks. */
export interface RowOrder {
  up?: () => void;
  down?: () => void;
  to?: () => void;
}

export const useTreeStore = create<TreeState>()((set) => ({
  current: {},
  setCurrent: (tree, key) => set((state) => ({ current: { ...state.current, [tree]: key } })),
  orders: {},
  setOrders: (tree, orders) => set((state) => ({ orders: { ...state.orders, [tree]: orders } })),
}));

/** What moves the row that has the focus, for the keyboard's actions; null while none that can move has it. */
export function focusedRowOrder(): RowOrder | null {
  const row = document.activeElement as HTMLElement | null;
  const key = row?.dataset?.["treeItem"];
  const tree = row?.closest<HTMLElement>("[data-tree]")?.dataset["tree"];
  return (key && tree && useTreeStore.getState().orders[tree]?.get(key)) || null;
}
