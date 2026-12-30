// How many rows of a View show, how far it is scrolled sideways, and which column of a
// board or which month of a calendar shows, for as long as this window is open: whoever comes
// back to a Database finds it as it was.
// How far down its page was scrolled, the frame keeps (`shell/same-place.ts`).

import type { Day } from "@loom/contract";
import { create } from "zustand";

interface Shown {
  /** By the View's id; of a board by that and the column's, of a calendar by that and the day's. */
  most: Readonly<Record<string, number | undefined>>;
  /** Both by the View's id. */
  aside: Readonly<Record<string, number>>;
  column: Readonly<Record<string, string>>;
  /** Of a calendar: the day it is at, by the View's id. Its month shows. */
  day: Readonly<Record<string, Day>>;
  /** With undefined as many as at first. */
  show: (of: string, most: number | undefined) => void;
  scrolled: (viewId: string, aside: number) => void;
  pick: (viewId: string, column: string) => void;
  goTo: (viewId: string, day: Day) => void;
}

export const useShownRows = create<Shown>()((set) => ({
  most: {},
  aside: {},
  column: {},
  day: {},
  show: (of, most) => set((state) => ({ most: { ...state.most, [of]: most } })),
  scrolled: (viewId, aside) => set((state) => ({ aside: { ...state.aside, [viewId]: aside } })),
  pick: (viewId, column) => set((state) => ({ column: { ...state.column, [viewId]: column } })),
  goTo: (viewId, day) => set((state) => ({ day: { ...state.day, [viewId]: day } })),
}));
