// A chat as a text to find in: every message of the Transcript, though only those
// around what shows are on the page.

import type { FoldedText } from "@loom/contract";
import { drawnText } from "../find/drawn-text.ts";
import type { TextToFind } from "../find/finding.ts";
import { wordsOfRow } from "./message-text.ts";
import type { TranscriptStore } from "./transcript-store.ts";

export function chatToFind({
  store,
  sessionId,
  scroller,
  drawRow,
}: {
  store: TranscriptStore;
  sessionId: string;
  /** Holds the drawn rows, each with its `data-index` in the Transcript's order. */
  scroller: HTMLElement;
  /** Stops following the chat down, and scrolls to where the row is or will be. */
  drawRow: (index: number, isDrawn: boolean) => void;
}): TextToFind {
  /** The passages' rows, by their index in the order. */
  let rows: number[] = [];
  const drawnRow = (index: number) =>
    scroller.querySelector<HTMLElement>(`[data-index="${index}"]`);
  const words = () => {
    const found: FoldedText[] = [];
    rows = [];
    for (const [index, id] of store.order(sessionId).entries()) {
      const row = store.row(sessionId, id);
      const text = row && wordsOfRow(row);
      if (!text) continue;
      rows.push(index);
      found.push(text);
    }
    return found;
  };
  return {
    passages: words,
    drawn: (passage) => {
      const row = drawnRow(rows[passage]!);
      return row && drawnText(row);
    },
    firstInSight: () => {
      words();
      const { top } = scroller.getBoundingClientRect();
      const first = [...scroller.querySelectorAll<HTMLElement>("[data-index]")]
        .filter((row) => row.getBoundingClientRect().bottom > top)
        .map((row) => Number(row.dataset.index));
      const passage = rows.findIndex((index) => index >= Math.min(...first));
      return passage < 0 ? rows.length : passage;
    },
    goTo: (passage) => {
      const index = rows[passage];
      if (index !== undefined) drawRow(index, drawnRow(index) !== null);
    },
    scroller,
    watch: (changed) => {
      const observer = new MutationObserver(changed);
      observer.observe(scroller, { childList: true, characterData: true, subtree: true });
      const unsubscribe = store.subscribe(sessionId, "rows", changed);
      const stop = readAhead(store, sessionId);
      return () => {
        observer.disconnect();
        unsubscribe();
        stop();
      };
    },
  };
}

/** Works out the words of a long chat a little at a time, so that the first letters typed don't wait for it. */
function readAhead(store: TranscriptStore, sessionId: string): () => void {
  let next = 0;
  let timer: ReturnType<typeof setTimeout>;
  const read = () => {
    const order = store.order(sessionId);
    const until = performance.now() + 8;
    while (next < order.length && performance.now() < until) {
      const row = store.row(sessionId, order[next++]!);
      if (row) wordsOfRow(row);
    }
    if (next < order.length) timer = setTimeout(read);
  };
  timer = setTimeout(read);
  return () => clearTimeout(timer);
}
