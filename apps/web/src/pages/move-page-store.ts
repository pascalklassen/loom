// "Move to…" for a Page: which one it is open for. The shell shows the dialog, so a
// row's menu, the Page's own and a shortcut all open the same one.

import { create } from "zustand";
import { focusedNow } from "../workspaces/workspace-commands.ts";

interface MovePageState {
  open: boolean;
  /** The Page being moved, or the last one that was. */
  pageId: string | null;
  /** What had the focus as it was asked for. */
  opener: HTMLElement | null;
}

export const useMovePage = create<MovePageState>()(() => ({
  open: false,
  pageId: null,
  opener: null,
}));

export function askWhereTo(pageId: string): void {
  useMovePage.setState({ open: true, pageId, opener: focusedNow() });
}
