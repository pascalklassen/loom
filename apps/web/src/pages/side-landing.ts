// Where a dragged block is let go beside another one: at a block's right edge, or pulled out
// over its left one. A block in columns stands for its column, so there it is beside that.

import type { Node } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { columnsWith, type Beside } from "./beside.ts";
import { held, holdsBlocks, type Held } from "./blocks.ts";
import { areBeside, rectAt } from "./drawn-blocks.ts";

/** How far into a block its right side reaches, at most, and as a part of its width. */
const rightSide = { most: 96, part: 0.25 };
/** How far a block is pulled to the left of where it was, and of the other one, to mean its left side. */
const pulled = 20;
/** Room above and below a block in which the pointer still means it. */
const near = 6;
/** Room before a column in which the pointer means it: its blocks have their grip there. */
const beforeColumn = 28;
/** Between a block and the line beside it. */
const off = 6;

/** From how much room on columns stand beside each other, in rem (page.css says the same). */
const roomFor = (columns: number): number => (columns > 2 ? 40 : 28);

/** Where a drag is. */
export interface Dragged {
  x: number;
  y: number;
  /** Where the left edge of what is dragged would be by now. */
  left: number;
  /** How far it went to the right since it was taken hold of. */
  by: number;
}

/** A place beside a block, and the line that shows it. */
export interface SideLanding {
  beside: Beside;
  x: number;
  top: number;
  bottom: number;
}

/** Whether so many columns stand beside each other there. */
export function hasRoom(view: EditorView, at: number, columns: number): boolean {
  const drawn = view.nodeDOM(at) as HTMLElement;
  const isThem = view.state.doc.nodeAt(at)!.type.name === "columns";
  const holder = isThem ? drawn : drawn.parentElement!;
  const { paddingLeft, paddingRight } = getComputedStyle(holder);
  const room =
    holder.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return room >= roomFor(columns) * rem;
}

/** One side of a block, and how far the drag is from its edge. */
interface Side extends SideLanding {
  away: number;
}

/** The side of a block that the drag is at: of one in another, the one whose edge is nearest. */
export function sideAt(view: EditorView, at: number, drag: Dragged): SideLanding | null {
  const { doc } = view.state;
  const blocks = held(view.state, at);
  if (!blocks) return null;
  const nearest = sidesAt(view, blocks, drag)
    .filter(({ beside }) => {
      const columns = columnsWith(doc, blocks, beside);
      return columns !== null && hasRoom(view, beside.at, columns);
    })
    // The innermost comes last, and is meant where two end at one edge.
    .toReversed()
    .toSorted((a, b) => a.away - b.away)[0];
  if (!nearest) return null;
  const { beside, x, top, bottom } = nearest;
  return { beside, x, top, bottom };
}

function sidesAt(view: EditorView, { from, to }: Held, { x, y, left, by }: Dragged): Side[] {
  const found: Side[] = [];
  const isAtHeight = (rect: DOMRect) => y >= rect.top - near && y <= rect.bottom + near;
  const add = (rect: DOMRect, { top, bottom }: DOMRect, at: number, index: number) => {
    const width = Math.min(rightSide.most, rect.width * rightSide.part);
    if (x >= rect.right - width) {
      const away = Math.abs(x - rect.right);
      found.push({ beside: { at, index: index + 1 }, x: rect.right + off, top, bottom, away });
    } else if (by < -pulled && left < rect.left - pulled && index === 0) {
      const away = rect.left - left;
      found.push({ beside: { at, index }, x: rect.left - off, top, bottom, away });
    }
  };
  const lookIn = (holder: Node, start: number) => {
    holder.forEach((block, offset) => {
      const at = start + offset;
      const rect = rectAt(view, at);
      if (!rect || !isAtHeight(rect) || block.type.name === "foldTitle") return;
      const isDragged = at >= from && at < to;
      if (block.type.name === "columns") {
        if (isDragged || !areBeside(view, at)) return;
        const all = block.children.map((column, index) => {
          const pos = view.state.doc.resolve(at + 1).posAtIndex(index);
          return { column, pos, index, rect: rectAt(view, pos)! };
        });
        const under = all.findLast((each) => each.rect.left - beforeColumn <= x) ?? all[0]!;
        add(under.rect, rect, at, under.index);
        lookIn(under.column, under.pos + 1);
        return;
      }
      if (holder.type.name !== "column") add(rect, rect, at, 0);
      if (isDragged) return;
      if (block.type.name === "tabs") {
        block.forEach((tab, inside) => lookIn(tab, at + 1 + inside + 1));
      } else if (holdsBlocks(block) && !isOthers(block, at, { from, to })) lookIn(block, at + 1);
    });
  };
  lookIn(view.state.doc, 0);
  return found;
}

/** What stands in other Pages too, unless the blocks are from there: only its own sides are meant. */
const isOthers = (block: Node, at: number, { from, to }: Held): boolean =>
  block.type.name === "synced" && !(from > at && to < at + block.nodeSize);
