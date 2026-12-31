// "Move to…" for a Page, or for several rows: which it is open for. The shell shows the dialog, so a
// row's menu, the Page's own and a shortcut all open the same one.

import { create } from "zustand";
import { focusedNow } from "../workspaces/workspace-commands.ts";

interface MovePageState {
  open: boolean;
  /** The Pages being moved, or the last ones that were. */
  pageIds: readonly string[];
  /** What had the focus as it was asked for. */
  opener: HTMLElement | null;
}

export const useMovePage = create<MovePageState>()(() => ({
  open: false,
  pageIds: [],
  opener: null,
}));

export const askWhereTo = (pageId: string): void => askWhereToWithAll([pageId]);

/** The same for several of one place, which go together. */
export function askWhereToWithAll(pageIds: readonly string[]): void {
  useMovePage.setState({ open: true, pageIds, opener: focusedNow() });
}
