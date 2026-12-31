// Blocks put beside others: next to a block both come to stand in columns, and next to columns
// they are one more of them. Where a drag means that is side-landing.ts's.

import { columnParts, mostColumns, ownWidths, widthsLike } from "@loom/pages";
import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { ReplaceAroundStep } from "@tiptap/pm/transform";
import {
  holdsBlocks,
  isList,
  moveTo,
  nodesOf,
  remove,
  reselect,
  wholly,
  type Held,
} from "./blocks.ts";

/** A place beside a block. */
export interface Beside {
  /** Where that block starts, or the columns that get one more. */
  at: number;
  /** Which column the blocks become: before a block they are 0, and behind it 1. */
  index: number;
}

const isColumns = (node: Node | null): boolean => node?.type.name === "columns";

/** The column that holds these blocks and nothing else, by where it starts; it goes along with them. */
function columnOfAll(doc: Node, blocks: Held): number | null {
  const { from, to } = wholly(doc, blocks);
  const $from = doc.resolve(from);
  const isAll = $from.parent.type.name === "column" && $from.parent.content.size === to - from;
  return isAll ? $from.before() : null;
}

/** How many columns stand there once the blocks do; null where they can't. */
export function columnsWith(doc: Node, blocks: Held, { at, index }: Beside): number | null {
  // Columns in one of these would be too narrow to stand beside each other.
  if (nodesOf(doc, blocks).some(isColumns)) return null;
  const all = wholly(doc, blocks);
  const target = doc.nodeAt(at)!;
  if (!isColumns(target)) return at >= all.from && at < all.to ? null : 2;
  const own = columnOfAll(doc, blocks);
  if (own !== null && doc.resolve(own).before() === at) {
    const now = doc.resolve(own).index();
    return index === now || index === now + 1 ? null : target.childCount;
  }
  return target.childCount < mostColumns ? target.childCount + 1 : null;
}

/** Another column of these blocks. Says where it starts. */
function insertColumn(tr: Transaction, { at, index }: Beside, column: Node): number {
  const columns = tr.doc.nodeAt(at)!;
  // It is as wide as they are on average, and they stay as they are to each other.
  const widths = ownWidths(columns);
  if (widths) {
    const own = widthsLike(widths.toSpliced(index, 0, columnParts / widths.length));
    tr.setNodeAttribute(at, "widths", own);
  }
  const start = tr.doc.resolve(at + 1).posAtIndex(index);
  tr.insert(start, column);
  return start;
}

/** Puts the block at `at` in columns with this one, and leaves it the node it was. Says where this one starts. */
function intoColumns(tr: Transaction, { at, index }: Beside, column: Node): number {
  const { nodes } = tr.doc.type.schema;
  const end = at + tr.doc.nodeAt(at)!.nodeSize;
  const own = nodes["column"]!.create();
  const both = nodes["columns"]!.create(null, index === 0 ? [column, own] : [own, column]);
  const before = index === 0 ? column.nodeSize : 0;
  const around = new Slice(Fragment.from(both), 0, 0);
  tr.step(new ReplaceAroundStep(at, end, at, end, around, before + 2));
  return index === 0 ? at + 1 : end + 3;
}

/** The column that starts at `own` goes to another place among those beside it. */
function reorder(tr: Transaction, own: number, index: number): void {
  const { doc, selection } = tr;
  const $own = doc.resolve(own);
  const [columns, now] = [$own.parent, $own.index()];
  const to = index > now ? index - 1 : index;
  const put = <T>(all: readonly T[]): T[] => all.toSpliced(now, 1).toSpliced(to, 0, all[now]!);
  const [first, last] = [Math.min(now, to), Math.max(now, to)];
  const [start, end] = [$own.posAtIndex(first), $own.posAtIndex(last + 1)];
  const size = columns.child(now).nodeSize;
  const landed = to > now ? end - size : start;
  const widths = ownWidths(columns);
  if (widths) tr.setNodeAttribute($own.before(), "widths", put(widths));
  tr.replaceWith(start, end, put(columns.children).slice(first, last + 1));
  reselect(tr, selection, (pos) => {
    if (pos < start || pos >= end) return pos;
    if (pos >= own && pos < own + size) return pos - own + landed;
    return pos + (to > now ? -size : size);
  });
}

/** The column that starts at `at` goes, and one that is left is no column any more. What is in the others stays where it is. */
function closeColumn(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at);
  const [columns, index, start] = [$at.parent, $at.index(), $at.before()];
  if (columns.childCount > 2) {
    const widths = ownWidths(columns);
    if (widths) tr.setNodeAttribute(start, "widths", widthsLike(widths.toSpliced(index, 1)));
    tr.delete(at, at + columns.child(index).nodeSize);
    return;
  }
  const from = $at.posAtIndex(1 - index) + 1;
  const to = from + columns.child(1 - index).content.size;
  tr.step(new ReplaceAroundStep(start, start + columns.nodeSize, from, to, Slice.empty, 0));
}

/** Takes blocks beside others. Says whether they can go there. */
export function moveBeside(tr: Transaction, blocks: Held, beside: Beside): boolean {
  const { doc, selection } = tr;
  const { from, to } = blocks;
  if (columnsWith(doc, blocks, beside) === null) return false;
  const emptied = columnOfAll(doc, blocks);
  const isTheirs = isColumns(doc.nodeAt(beside.at));
  if (isTheirs && emptied !== null && doc.resolve(emptied).before() === beside.at) {
    reorder(tr, emptied, beside.index);
    return true;
  }
  const steps = tr.steps.length;
  const column = doc.type.schema.nodes["column"]!.create(null, nodesOf(doc, blocks));
  const start = (isTheirs ? insertColumn : intoColumns)(tr, beside, column);
  const map = tr.mapping.slice(steps);
  // An item came with a list of its own.
  const landed = start + 1 + (isList(doc.resolve(from).parent) ? 1 : 0);
  reselect(tr, selection, (pos) => (pos >= from && pos < to ? landed + pos - from : map.map(pos)));
  remove(tr, { from: map.map(from), to: map.map(to, -1) });
  if (emptied !== null) closeColumn(tr, tr.mapping.slice(steps).map(emptied));
  return true;
}

/** Takes blocks to `at`, a place `landings` gives, and the column with them that held nothing else. */
export function dropAt(tr: Transaction, blocks: Held, at: number): boolean {
  const emptied = columnOfAll(tr.doc, blocks);
  const steps = tr.steps.length;
  if (!moveTo(tr, blocks, at)) return false;
  if (emptied !== null) closeColumn(tr, tr.mapping.slice(steps).map(emptied));
  return true;
}

/** The block these are in, or are, that stands in the text itself or in what holds blocks as that does. */
export function topmost(doc: Node, { from }: Held): number {
  let $from = doc.resolve(from);
  while (!holdsBlocks($from.parent)) $from = doc.resolve($from.before());
  return $from.pos;
}

/** Beside the block above these: the place, or why there is none. Blocks in a column stand beside others already. */
export function besideAbove(doc: Node, blocks: Held): Beside | "none above" | "in columns" {
  const $from = doc.resolve(topmost(doc, blocks));
  if ($from.parent.type.name === "column" || isColumns($from.nodeAfter)) return "in columns";
  const above = $from.nodeBefore;
  if (!above || above.type.name === "foldTitle") return "none above";
  return { at: $from.pos - above.nodeSize, index: isColumns(above) ? above.childCount : 1 };
}
