// A chat as a text to find in: every message of the Transcript, though only those
// around what shows are on the page. A question or a plan that waits for the person
// is on its card instead, out of the scrolling Transcript.

import type { FoldedText } from "@loom/contract";
import { drawnText } from "../find/drawn-text.ts";
import type { TextToFind } from "../find/finding.ts";
import { wordsOfRow } from "./message-text.ts";
import type { TranscriptStore } from "./transcript-store.ts";

export function chatToFind({
  store,
  sessionId,
  scroller,
  cards,
  drawRow,
}: {
  store: TranscriptStore;
  sessionId: string;
  /** Holds the drawn rows, each with its id in `data-row`. A stretch of steps that is folded has the id of its first in `data-from`. */
  scroller: HTMLElement;
  /** Holds the cards that wait for the person, each with its row's id in `data-row`. */
  cards: HTMLElement;
  /** Stops following the chat down. A row that isn't drawn yet it scrolls to, and folds open what holds it. */
  drawRow: (rowId: string, isDrawn: boolean) => void;
}): TextToFind {
  /** The passages' rows, by their id. */
  let rows: string[] = [];
  const words = () => {
    const found: FoldedText[] = [];
    rows = [];
    for (const id of store.order(sessionId)) {
      const row = store.row(sessionId, id);
      const text = row && wordsOfRow(row);
      if (!text) continue;
      rows.push(id);
      found.push(text);
    }
    return found;
  };
  return {
    passages: words,
    drawn: (passage) => {
      const row = rowIn(cards, rows[passage]!) ?? rowIn(scroller, rows[passage]!);
      return row && drawnText(row);
    },
    firstInSight: () => {
      words();
      const { top } = scroller.getBoundingClientRect();
      const first = [...scroller.querySelectorAll<HTMLElement>("[data-row], [data-from]")].find(
        (row) => row.getBoundingClientRect().bottom > top,
      );
      const order = store.order(sessionId);
      const seen = new Set(
        first && order.slice(order.indexOf(first.dataset.row ?? first.dataset.from ?? "")),
      );
      const passage = rows.findIndex((id) => seen.has(id));
      return passage < 0 ? rows.length : passage;
    },
    goTo: (passage) => {
      const id = rows[passage];
      if (id === undefined || rowIn(cards, id)) return;
      const row = rowIn(scroller, id);
      drawRow(id, row !== null);
      // A thought and a plan that was answered are folded away under their line.
      const found = store.row(sessionId, id);
      if (found?.kind === "tool" || (found?.kind === "text" && found.thinking)) {
        row?.querySelector<HTMLElement>("button[aria-expanded=false]")?.click();
      }
    },
    scroller,
    watch: (changed) => {
      const observer = new MutationObserver(changed);
      for (const part of [scroller, cards]) {
        observer.observe(part, { childList: true, characterData: true, subtree: true });
      }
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

const rowIn = (place: HTMLElement, id: string) =>
  place.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`);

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
