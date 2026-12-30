// A button for new rows in a Page's text (set-up-block.ts): a press asks for a few values and
// adds a row to its Database. It holds what it says, what it asks for and which Template the
// rows start from.

import { newRowSettings, type NewRowSettings } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { allIn, asHtml, setUpBlock } from "./set-up-block.ts";

const [name, mark] = ["newRow", "new-row-in"];

/** What such a button is: which Database gets the rows, and how. */
export interface NewRowAttrs extends NewRowSettings {
  /** The Database, by its Page's id. */
  database: string;
}

export const NewRowBlock = setUpBlock({
  name,
  called: "a button for new rows",
  mark,
  settings: newRowSettings,
  plain: newRowSettings.parse({}),
});

/** What its element says of it, to be read back from a copy. */
export const newRowAsHtml = (node: Node): Record<string, string> => asHtml(node, mark);

/** The button a node of the text is, if it is one. */
export const newRowIn = (node: Node | null | undefined): NewRowAttrs | null =>
  node?.type.name === name ? (node.attrs as NewRowAttrs) : null;

/** Every such button in a text, from top to bottom. */
export const newRowsIn = (doc: Node): NewRowAttrs[] => allIn(doc, newRowIn);
