// A match in a text that somebody opened from Search: the Page or the chat goes to its
// passage and marks it, as soon as it is there, or at once if it is open already.

import { searchWords } from "@loom/contract";
import { useEffect, useRef } from "react";
import { create } from "zustand";
import { pageScroller } from "../pages/page-find.tsx";
import { markFile, markPassage } from "./found-marks.ts";

interface PassageToShow {
  /** The Page's or the chat's step in the trail. */
  key: string;
  words: readonly string[];
  /** The Attachment that says them: the passage is the file's own line. */
  file: string | undefined;
}

const usePassageToShow = create<{ asked: PassageToShow | null }>()(() => ({ asked: null }));

/** Asks the Page or chat of this step for the passage that `typed` leads to, or for its `file` that says it. */
export function showPassage(key: string, typed: string, file?: string): void {
  usePassageToShow.setState({ asked: { key, words: searchWords(typed), file } });
}

const useAskedOf = (key: string) =>
  usePassageToShow((state) => (state.asked?.key === key ? state.asked : null));

/** The words this Page or chat is asked to show, until it has (`shown`). */
export function usePassageAsked(key: string): readonly string[] | null {
  return useAskedOf(key)?.words ?? null;
}

/** It has been shown, or isn't there any more. */
export function passageShown(): void {
  usePassageToShow.setState({ asked: null });
}

/** Shows the passage asked for in the Page's text, which `root` finds, once `ready`. */
export function useShownPassage(key: string, ready: boolean, root: () => Element | null): void {
  const asked = useAskedOf(key);
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    const element = ready && asked ? root() : null;
    if (!element || !asked) return;
    unmark.current?.();
    unmark.current = null;
    const mark = () => {
      if (!element.isConnected) return;
      const { words, file } = asked;
      unmark.current = file
        ? markFile(element, file, pageScroller(element))
        : markAsDrawn(element, words);
    };
    mark();
    // A picture's caption or a file's name is drawn a moment after the text around it.
    if (!unmark.current) requestAnimationFrame(mark);
    passageShown();
  }, [ready, asked, root]);
  useEffect(() => () => unmark.current?.(), []);
}

/**
 * Marks the passage, and again when it is drawn anew, as code is once it gets its
 * buttons and its colours: the letters the marks were on are gone then. Not once the
 * person has scrolled on, nor when they clicked or typed the marks away.
 */
function markAsDrawn(element: Element, words: readonly string[]): (() => void) | null {
  const scroller = pageScroller(element);
  let unmark = markPassage(element, words, scroller);
  let marks = marksNow();
  if (!unmark || !marks) return unmark;
  const redrawn = new MutationObserver(() => {
    if (!marks || marks !== marksNow()) stop();
    else if ([...marks].some(({ collapsed }) => collapsed)) {
      unmark?.();
      unmark = markPassage(element, words, scroller);
      marks = marksNow();
    }
  });
  const stop = () => {
    redrawn.disconnect();
    for (const scrolls of ["wheel", "touchmove"]) window.removeEventListener(scrolls, stop);
  };
  redrawn.observe(element, { subtree: true, childList: true });
  for (const scrolls of ["wheel", "touchmove"]) {
    window.addEventListener(scrolls, stop, { passive: true });
  }
  return () => {
    stop();
    unmark?.();
  };
}

const marksNow = () => ("highlights" in CSS ? CSS.highlights.get("found") : undefined);
