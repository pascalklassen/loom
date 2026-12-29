// What waits on this device to be sent, as far as the screen says so. Apart from
// what does the work (unsent.ts), since the top bar is there before any Page is.

import type { Unsent } from "@loom/pages";
import { create } from "zustand";

/** Words the server won't take any more. They stay here until the person removes them. */
export interface Undelivered {
  pageId: string;
  /** What the Page was called. */
  called: string;
  unsent: Unsent;
}

interface UnsentState {
  /** The entries of copies in this tab that wait to be sent. */
  waiting: ReadonlySet<string>;
  /**
   * What is wrong with keeping them: this device has no room, or the browser threw
   * away what was there, which is kept again now.
   */
  trouble: {
    why: "full" | "cleared";
    /** What wasn't sent, to copy; `nameOf` says what a link to a Page shows. */
    words: (nameOf: (pageId: string) => string) => string;
  } | null;
  /** By their entry. */
  undelivered: Readonly<Record<string, Undelivered>>;
}

export const useUnsent = create<UnsentState>(() => ({
  waiting: new Set(),
  trouble: null,
  undelivered: {},
}));
