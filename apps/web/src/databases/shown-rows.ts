// How many rows of a View show, how far it is scrolled sideways, and which column of a
// board shows where only one does, for as long as this window is open: whoever comes
// back to a Database finds it as it was.
// How far down its page was scrolled, the frame keeps (`shell/same-place.ts`).

import { create } from "zustand";

interface Shown {
  /** By the View's id; of a board by that and the column's. */
  most: Readonly<Record<string, number>>;
  /** Both by the View's id. */
  aside: Readonly<Record<string, number>>;
  column: Readonly<Record<string, string>>;
  show: (of: string, most: number) => void;
  scrolled: (viewId: string, aside: number) => void;
  pick: (viewId: string, column: string) => void;
}

export const useShownRows = create<Shown>()((set) => ({
  most: {},
  aside: {},
  column: {},
  show: (of, most) => set((state) => ({ most: { ...state.most, [of]: most } })),
  scrolled: (viewId, aside) => set((state) => ({ aside: { ...state.aside, [viewId]: aside } })),
  pick: (viewId, column) => set((state) => ({ column: { ...state.column, [viewId]: column } })),
}));
