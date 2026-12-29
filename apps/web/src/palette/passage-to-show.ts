// A match in a text that somebody opened from Search: the Page or the chat goes to its
// passage and marks it, as soon as it is there, or at once if it is open already.

import { searchWords } from "@loom/contract";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { pageScroller } from "../pages/page-find.tsx";
import { markPassage } from "./found-marks.ts";

interface PassageToShow {
  /** The Page's or the chat's step in the trail. */
  key: string;
  words: readonly string[];
}

const usePassageToShow = create<{ asked: PassageToShow | null }>()(() => ({ asked: null }));

/** Asks the Page or chat of this step for the passage that `typed` leads to. */
export function showPassage(key: string, typed: string): void {
  usePassageToShow.setState({ asked: { key, words: searchWords(typed) } });
}

/** The words this Page or chat is asked to show, until it has (`shown`). */
export function usePassageAsked(key: string): readonly string[] | null {
  return usePassageToShow((state) => (state.asked?.key === key ? state.asked.words : null));
}

/** It has been shown, or isn't there any more. */
export function passageShown(): void {
  usePassageToShow.setState({ asked: null });
}

/** Shows the passage asked for in the Page's text, which `root` finds, once `ready`. */
export function useShownPassage(key: string, ready: boolean, root: () => Element | null): void {
  const words = usePassageAsked(key);
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    const element = ready && words ? root() : null;
    if (!element || !words) return;
    unmark.current?.();
    unmark.current = markPassage(element, words, pageScroller(element));
    passageShown();
  }, [ready, words, root]);
  useEffect(() => () => unmark.current?.(), []);
}
