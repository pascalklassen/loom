// The Views of a Database in a Page's text (set-up-block.ts): one or more, of which one
// shows at a time. The block holds how each is set up and what it is called, and by its id
// which Database they look at: no rows, and no names of what is in it.
//
// The settings of the first View are the block's own, each an attribute; the others are
// one attribute together. So a View that stands alone is changed a setting at a time.

import {
  viewBlockSettings,
  viewSettings,
  type ViewBlockSettings,
  type ViewSettings,
} from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { allIn, asHtml, isSame, setUpBlock } from "./set-up-block.ts";

const [name, mark] = ["view", "view"];

/** What such a block is: whose rows it shows, and how. */
export interface ViewAttrs extends ViewBlockSettings {
  /** The Database, by its Page's id. */
  database: string;
}

/** One View of a block. Only the first can be without a name. */
export interface ViewInBlock extends ViewSettings {
  name: string | null;
}

export const ViewBlock = setUpBlock({
  name,
  called: "a View",
  mark,
  settings: viewBlockSettings,
  plain: viewBlockSettings.parse({ shown: [] }),
});

/** What its element says of it, to be read back from a copy. */
export const viewAsHtml = (node: Node): Record<string, string> => asHtml(node, mark);

/** The block of Views a node of the text is, if it is one. */
export const viewIn = (node: Node | null | undefined): ViewAttrs | null =>
  node?.type.name === name ? (node.attrs as ViewAttrs) : null;

/** Every such block in a text, from top to bottom. */
export const viewsIn = (doc: Node): ViewAttrs[] => allIn(doc, viewIn);

/** The Views of a block, in order: at least one. */
export function viewsOfBlock({
  database: _id,
  more,
  hidesControls: _hides,
  ...first
}: ViewAttrs): ViewInBlock[] {
  // One that was kept before Loom had some setting has that as in a plain one.
  return [first, ...more.map((each) => ({ ...viewSettings.parse(each), name: each.name }))];
}

/** Every View in a text, also those that stand behind another in their block. */
export const everyViewIn = (doc: Node): (ViewInBlock & Pick<ViewAttrs, "database">)[] =>
  viewsIn(doc).flatMap((block) =>
    viewsOfBlock(block).map((view) => ({ ...view, database: block.database })),
  );

/** What a block's Views are set by; the rest is the block's own, whichever of them shows. */
type SetViews = Omit<ViewBlockSettings, "hidesControls">;

/** What a block is set to so that it has these Views. `unnamed` is what one without a name is called behind another. */
export function blockOfViews(
  [first, ...others]: readonly [ViewInBlock, ...ViewInBlock[]],
  unnamed: (view: ViewInBlock) => string,
): SetViews {
  return { ...first, more: others.map((each) => ({ ...each, name: each.name ?? unnamed(each) })) };
}

/** Sets the block at `at` to this, a step for each setting that is another one then. */
export function setViewBlock(tr: Transaction, at: number, to: Partial<ViewBlockSettings>): void {
  const now = viewIn(tr.doc.nodeAt(at));
  if (!now) return;
  for (const [field, value] of Object.entries(to)) {
    if (!isSame(now[field as keyof ViewBlockSettings], value)) {
      tr.setNodeAttribute(at, field, value);
    }
  }
}
