// Whether a Custom block runs in this window. A website that shows in a Page gives way then:
// frames in one window can send each other words, whatever holds them, so a block could hand
// its rows to a website that listens (docs/adr/0023-a-website-shows-in-a-frame-of-its-own.md).

import { useLayoutEffect } from "react";
import { create } from "zustand";

const useRunning = create<{ blocks: number }>()(() => ({ blocks: 0 }));
const count = (by: number) => useRunning.setState(({ blocks }) => ({ blocks: blocks + by }));

/** For what runs one: from before its frame is there until after it is gone. */
export function useRunsBlock(): void {
  useLayoutEffect(() => {
    count(1);
    return () => count(-1);
  }, []);
}

export const useBlockRuns = (): boolean => useRunning(({ blocks }) => blocks > 0);
