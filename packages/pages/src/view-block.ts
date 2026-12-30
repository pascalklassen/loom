// A View of a Database in a Page's text (set-up-block.ts). It holds how that View is set up,
// and by its id which Database it looks at: no rows, and no names.

import { viewSettings, type ViewSettings } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { allIn, asHtml, setUpBlock } from "./set-up-block.ts";

const [name, mark] = ["view", "view"];

/** What a View in a text is: whose rows it shows, and how. */
export interface ViewAttrs extends ViewSettings {
  /** The Database, by its Page's id. */
  database: string;
}

export const ViewBlock = setUpBlock({
  name,
  called: "a View",
  mark,
  settings: viewSettings,
  plain: viewSettings.parse({ shown: [] }),
});

/** What its element says of it, to be read back from a copy. */
export const viewAsHtml = (node: Node): Record<string, string> => asHtml(node, mark);

/** The View a node of the text is, if it is one. */
export const viewIn = (node: Node | null | undefined): ViewAttrs | null =>
  node?.type.name === name ? (node.attrs as ViewAttrs) : null;

/** Every View in a text, from top to bottom. */
export const viewsIn = (doc: Node): ViewAttrs[] => allIn(doc, viewIn);
