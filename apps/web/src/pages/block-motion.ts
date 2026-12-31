// How blocks move over a Page: a faint copy of what the grip drags follows the pointer, and
// after any move each block glides from where it was to where it is now.

import type { Node } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { glide, lift, type Lifted, type Point } from "@loom/ui/lib/motion";
import { blocksOf, type Held } from "./blocks.ts";
import { rectAt } from "./drawn-blocks.ts";

/** What these blocks are drawn as. */
function drawnAs(view: EditorView, { from, to }: Held): HTMLElement[] {
  const drawn: HTMLElement[] = [];
  view.state.doc.nodesBetween(from, to, (_, pos) => {
    if (pos < from) return true;
    const element = view.nodeDOM(pos);
    if (element instanceof HTMLElement) drawn.push(element);
    return false;
  });
  return drawn;
}

/** A copy of these blocks, in the look of the text they are in. */
export function liftBlocks(view: EditorView, blocks: Held, pointer: Point): Lifted | null {
  const drawn = drawnAs(view, blocks);
  const within = view.dom.parentElement;
  if (!within || drawn.length === 0) return null;
  return lift(drawn, { within, pointer, className: "page-text" });
}

/** Where every block is that shows, by the block itself: one that only moves stays the same. */
function places(view: EditorView): Map<Node, DOMRect> {
  const { doc } = view.state;
  return new Map(
    blocksOf(doc).flatMap((pos) => {
      const rect = rectAt(view, pos);
      return rect ? [[doc.nodeAt(pos)!, rect] as const] : [];
    }),
  );
}

/**
 * Makes a change that puts blocks elsewhere, and lets them glide there. Those that were
 * dragged come from where their copy is.
 */
export function glideBlocks(
  view: EditorView,
  change: () => void,
  dragged?: { blocks: Held; copy: Lifted },
): void {
  const before = places(view);
  const { top, left } = view.dom.getBoundingClientRect();
  const moved = new Map<Node, Point>();
  if (dragged) {
    const { blocks, copy } = dragged;
    const { doc } = view.state;
    const rects = drawnAs(view, blocks).map((element) => element.getBoundingClientRect());
    const corner = copy.corner();
    const by = {
      x: corner.x - Math.min(...rects.map((rect) => rect.left)),
      y: corner.y - Math.min(...rects.map((rect) => rect.top)),
    };
    for (const pos of blocksOf(doc)) {
      if (pos >= blocks.from && pos < blocks.to) moved.set(doc.nodeAt(pos)!, by);
    }
  }
  change();
  // The text may have been scrolled along, which moves no block in it.
  const now = view.dom.getBoundingClientRect();
  const { doc } = view.state;
  let within = 0;
  for (const pos of blocksOf(doc)) {
    // What is in a block that glides goes with it.
    if (pos < within) continue;
    const node = doc.nodeAt(pos)!;
    const was = before.get(node);
    const is = rectAt(view, pos);
    if (!was || !is) continue;
    within = pos + node.nodeSize;
    const from = moved.get(node);
    const by = {
      x: was.left - left - (is.left - now.left) + (from?.x ?? 0),
      y: was.top - top - (is.top - now.top) + (from?.y ?? 0),
    };
    const isInSight = is.top < innerHeight && is.bottom + Math.max(by.y, 0) > 0;
    const element = view.nodeDOM(pos);
    if (isInSight && element instanceof Element) glide(element, by, from ? { opacity: 0.5 } : {});
  }
}
