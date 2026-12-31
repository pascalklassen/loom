// Changes to a View, a button for new rows or a Custom block in a text, a setting at a time.

import type { Node } from "@tiptap/pm/model";
import { AttrStep } from "@tiptap/pm/transform";
import { customBlockIn } from "./custom-block-in-text.ts";
import { newRowIn } from "./new-row-block.ts";
import { isSame } from "./set-up-block.ts";
import { viewIn } from "./view-block.ts";

/** The Page that such a block is about, a Database or a Custom block; null for any other block. */
export const aboutIn = (node: Node | null | undefined): string | null =>
  (viewIn(node) ?? newRowIn(node))?.database ?? customBlockIn(node)?.block ?? null;

/** Whether two nodes are such a block of one kind, about the same Page, however each is set up. */
export const isSameSetUp = (one: Node, other: Node): boolean =>
  one.type === other.type && aboutIn(one) !== null && aboutIn(one) === aboutIn(other);

/** What makes the block at `at` into another about the same Page: a step for each setting that differs. */
export const settingSteps = (before: Node, after: Node, at: number): AttrStep[] =>
  Object.keys(before.attrs)
    .filter((field) => !isSame(before.attrs[field], after.attrs[field]))
    .map((field) => new AttrStep(at, field, after.attrs[field]));

/**
 * A block as it is `now`, with each setting that was changed from `before` to `wrote`
 * put back, unless someone has set it again since. `left` says whether there was such a one.
 */
export function settingsPutBack(
  now: Node,
  { before, wrote }: { before: Node; wrote: Node },
): { block: Node; left: boolean } {
  const attrs = { ...now.attrs };
  let left = false;
  for (const field of Object.keys(attrs)) {
    const [was, came, is] = [before, wrote, now].map((node) => node.attrs[field] as unknown);
    if (isSame(was, came) || isSame(is, was)) continue;
    if (isSame(is, came)) attrs[field] = was;
    else left = true;
  }
  return { block: now.type.create(attrs), left };
}
