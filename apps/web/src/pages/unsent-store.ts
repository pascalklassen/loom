// What waits on this device to be sent, as far as the screen says so. Apart from
// what does the work (unsent.ts), since the top bar is there before any Page is.

import type { NameOf, PageSync, Unsent } from "@loom/pages";
import { create } from "zustand";

/** What the server won't take any more. It stays here until the person removes it. */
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
    /** What wasn't sent, to copy; `nameOf` says what a link shows. */
    words: (nameOf: NameOf) => string;
  } | null;
  /** By their entry. */
  undelivered: Readonly<Record<string, Undelivered>>;
}

export const useUnsent = create<UnsentState>(() => ({
  waiting: new Set(),
  trouble: null,
  undelivered: {},
}));

/** The copies in this tab that may still have something to send, with their Pages' ids. */
export const copies = new Map<PageSync, string>();

/**
 * Has the server know what was typed in a Page here, before it does something with that
 * Page. False when it can't be sent now.
 */
export async function allSent(pageId: string): Promise<boolean> {
  const its = [...copies].flatMap(([copy, id]) => (id === pageId ? [copy.sent()] : []));
  return (await Promise.all(its)).every(Boolean);
}
