// "Repeat…": the Template whose repeat is set up, or the row one is made from, and what
// the panel stands at. The shell shows it, so a row's menu, the Page's own and the line on a
// Template all open the same one.

import { create } from "zustand";
import { focusedNow } from "../workspaces/workspace-commands.ts";

interface Repeating {
  /** Null while it is closed. */
  pageId: string | null;
  at: HTMLElement | null;
}

export const useRepeating = create<Repeating>()(() => ({ pageId: null, at: null }));

export const askRepeat = (pageId: string): void =>
  useRepeating.setState({ pageId, at: focusedNow() });
export const closeRepeat = (): void => useRepeating.setState({ pageId: null, at: null });
