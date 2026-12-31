// How many rows of a View show, how far it is scrolled sideways, which column of a board or
// which month of a calendar shows, which words its rows are narrowed down to, and which View
// of a block in a Page's text shows, for as long as this window is open: whoever comes back
// to a Database finds it as it was.
// How far down its page was scrolled, the frame keeps (`shell/same-place.ts`).

import type { Day } from "@loom/contract";
import { createContext, use } from "react";
import { create } from "zustand";

interface Shown {
  /** By the View's id; of a board by that and the column's, of a calendar by that and the day's. */
  most: Readonly<Record<string, number | undefined>>;
  /** Both by the View's id. */
  aside: Readonly<Record<string, number>>;
  column: Readonly<Record<string, string>>;
  /** Of a calendar: the day it is at, by the View's id. Its month shows. */
  day: Readonly<Record<string, Day>>;
  /** Which View of a block in a Page's text shows, by the block (`pages/view-block.tsx`). */
  tab: Readonly<Record<string, number>>;
  /** What the rows of a View are narrowed down to, by its id, while its field is open (`find-rows.tsx`). */
  typed: Readonly<Record<string, string | null>>;
  /** With undefined as many as at first. */
  show: (of: string, most: number | undefined) => void;
  scrolled: (viewId: string, aside: number) => void;
  pick: (viewId: string, column: string) => void;
  goTo: (viewId: string, day: Day) => void;
  turnTo: (block: string, tab: number) => void;
  type: (viewId: string, words: string | null) => void;
}

export const useShownRows = create<Shown>()((set) => ({
  most: {},
  aside: {},
  column: {},
  day: {},
  tab: {},
  typed: {},
  show: (of, most) => set((state) => ({ most: { ...state.most, [of]: most } })),
  scrolled: (viewId, aside) => set((state) => ({ aside: { ...state.aside, [viewId]: aside } })),
  pick: (viewId, column) => set((state) => ({ column: { ...state.column, [viewId]: column } })),
  goTo: (viewId, day) => set((state) => ({ day: { ...state.day, [viewId]: day } })),
  type: (viewId, words) => set((state) => ({ typed: { ...state.typed, [viewId]: words } })),
  turnTo: (block, tab) => set((state) => ({ tab: { ...state.tab, [block]: tab } })),
}));

/** On paper nobody can ask for more, so all of them show (`print/printed-page.tsx`). */
export const OnPaper = createContext(false);

/** What a day is said by: paper is read on another one, where "Tomorrow" is wrong. */
export const useSaidFrom = (today: Day): Day | undefined => (use(OnPaper) ? undefined : today);

/** How many the person asked to see of each; undefined for as many as show at first. */
export function useAskedRows(): (of: string) => number | undefined {
  const onPaper = use(OnPaper);
  const most = useShownRows((state) => state.most);
  return (of) => (onPaper ? Infinity : most[of]);
}
