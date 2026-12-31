// The keys of a Page's text for how words look and what kind of block they are in: the
// usual ones. They are the text's own, so no action has them and Settings doesn't
// list them; the bar over selected words shows them.

import type { Chord } from "./chords.ts";

/** By the name of the mark. */
export const lookKeys = {
  bold: "Mod+B",
  italic: "Mod+I",
  strike: "Mod+Shift+S",
  highlight: "Mod+Shift+H",
  code: "Mod+E",
  link: "Mod+K",
} satisfies Record<string, Chord>;

/** By the kind's id in pages/block-kinds.ts. A callout has none that is usual. */
export const kindKeys: Readonly<Record<string, Chord>> = {
  text: "Mod+Alt+0",
  "heading-1": "Mod+Alt+1",
  "heading-2": "Mod+Alt+2",
  "heading-3": "Mod+Alt+3",
  numbers: "Mod+Shift+7",
  bullets: "Mod+Shift+8",
  checklist: "Mod+Shift+9",
  quote: "Mod+Shift+B",
  code: "Mod+Alt+C",
};

/** For the blocks the caret is in, or those that are marked. */
export const moveKeys = { up: "Alt+ArrowUp", down: "Alt+ArrowDown" } satisfies Record<
  string,
  Chord
>;

/** For a table's row or column, once it is selected as a whole. */
export const moveLineKeys = {
  row: { back: moveKeys.up, on: moveKeys.down },
  column: { back: "Alt+ArrowLeft", on: "Alt+ArrowRight" },
} satisfies Record<string, Record<string, Chord>>;
