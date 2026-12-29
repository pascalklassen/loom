// How many rows of a View show, and how far its table is scrolled sideways, for as
// long as this window is open: whoever comes back to a Database finds it as it was.
// How far down its page was scrolled, the frame keeps (`shell/same-place.ts`).

import { create } from "zustand";

interface Shown {
  /** By the View's id. */
  most: Readonly<Record<string, number>>;
  aside: Readonly<Record<string, number>>;
  show: (viewId: string, most: number) => void;
  scrolled: (viewId: string, aside: number) => void;
}

export const useShownRows = create<Shown>()((set) => ({
  most: {},
  aside: {},
  show: (viewId, most) => set((state) => ({ most: { ...state.most, [viewId]: most } })),
  scrolled: (viewId, aside) => set((state) => ({ aside: { ...state.aside, [viewId]: aside } })),
}));
