// What can be done to the blocks of a Page's text, apart from how it looks: find
// the block at a place, mark, move, turn into another kind, duplicate and delete.
// A block is what stands directly in the text, or one item of a list with all
// that is in it. Every change is made on a transaction, and leaves the selection
// on the words it was on.

import { Fragment, Slice, type Node, type ResolvedPos, type Schema } from "@tiptap/pm/model";
import {
  NodeSelection,
  Selection,
  TextSelection,
  type EditorState,
  type SelectionBookmark,
  type Transaction,
} from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";

/** Blocks side by side, by where they start and end. */
export interface Held {
  from: number;
  to: number;
}

/** The text and what is selected in it: a state, or a transaction on its way. */
type Text = Pick<EditorState, "doc" | "selection">;

const isList = (node: Node): boolean => node.type.isInGroup("list");

/** A block without words that the caret can't stand in, such as a divider. */
export const isSolid = (node: Node): boolean => node.isAtom && !node.isText;

/** Whether a block is made of lines, so that it can be turned into another kind. A table isn't. */
export const hasLines = (node: Node): boolean =>
  !isSolid(node) && node.type.spec["tableRole"] === undefined;

// ---------------------------------------------------------------- finding blocks

/** Where the block at `pos` starts. */
export function blockAt(doc: Node, pos: number): number | null {
  const $pos = doc.resolve(pos);
  let start: number | null = null;
  for (let depth = 0; ; depth += 1) {
    const parent = $pos.node(depth);
    const inside = depth < $pos.depth;
    const child = inside ? $pos.node(depth + 1) : $pos.nodeAfter;
    if (!child) return start;
    const at = inside ? $pos.before(depth + 1) : pos;
    if (depth === 0 || isList(parent)) {
      if (!isList(child)) start = at;
    } else if (!isList(child)) return start;
    if (!inside) return start ?? at;
  }
}

/** Where each block starts, from top to bottom; an item's own items come after it. */
export function blocksOf(doc: Node): number[] {
  const found: number[] = [];
  doc.descendants((node, pos, parent) => {
    if (isList(node)) return true;
    const isBlock = parent === doc || (parent !== null && isList(parent));
    if (isBlock) found.push(pos);
    return isBlock && parent !== doc;
  });
  return found;
}

/** What the block at `$at` is in: its item, or the list if that stands in the text itself. */
const around = ($at: ResolvedPos): ResolvedPos =>
  $at.doc.resolve($at.before($at.depth === 1 ? 1 : $at.depth - 1));

/** The blocks from one to the other, as far out as both are side by side. */
function cover(doc: Node, anchor: number, head: number): Held & { head: number } {
  let $anchor = doc.resolve(anchor);
  let $head = doc.resolve(head);
  while (!$anchor.sameParent($head)) {
    if ($anchor.depth >= $head.depth) $anchor = around($anchor);
    else $head = around($head);
  }
  const last = $anchor.max($head);
  return {
    from: $anchor.min($head).pos,
    to: last.pos + last.nodeAfter!.nodeSize,
    head: $head.pos,
  };
}

/**
 * What an action is about: the blocks that are marked, or those the selection is
 * in. With `at`, the block there, unless it is one of the marked ones.
 */
export function held({ doc, selection }: Text, at?: number): Held | null {
  const marked = selection instanceof MarkedBlocks ? selection : null;
  if (at !== undefined && !(marked && at >= marked.from && at < marked.to)) {
    const node = doc.nodeAt(at);
    return node && { from: at, to: at + node.nodeSize };
  }
  if (marked) return { from: marked.from, to: marked.to };
  const { from, to } = selection;
  const first = blockAt(doc, from);
  const last = blockAt(doc, Math.max(from, to - 1));
  return first === null || last === null ? null : cover(doc, first, last);
}

// ---------------------------------------------------------------- marked blocks

const startsBlock = (doc: Node, pos: number): boolean => {
  const { parent, nodeAfter } = doc.resolve(pos);
  return nodeAfter !== null && (parent === doc || isList(parent));
};

/** Whole blocks, marked from one to another, in place of a selection of words. */
export class MarkedBlocks extends Selection {
  /** The block marked first. */
  readonly first: number;
  /** The one the arrow keys go on from, with `Shift`. */
  readonly last: number;
  /** Where the caret was, inside what is marked. */
  readonly caret: number | null;

  constructor(doc: Node, first: number, last = first, caret: number | null = null) {
    const { from, to, head } = cover(doc, first, last);
    const upwards = head < first;
    super(doc.resolve(upwards ? to : from), doc.resolve(upwards ? from : to));
    this.first = first;
    this.last = head;
    this.caret = caret;
  }

  override map(doc: Node, mapping: Mappable): Selection {
    return new MarkedPlaces(this.first, this.last, this.caret).map(mapping).resolve(doc);
  }

  override content(): Slice {
    const { doc, parent } = this.$from;
    const blocks = doc.slice(this.from, this.to);
    return isList(parent)
      ? new Slice(Fragment.from(parent.copy(blocks.content)), 1, 1)
      : new Slice(blocks.content, 0, 0);
  }

  override eq(other: Selection): boolean {
    return other instanceof MarkedBlocks && other.first === this.first && other.last === this.last;
  }

  override toJSON() {
    return { type: "blocks", first: this.first, last: this.last };
  }

  static override fromJSON(doc: Node, { first, last }: { first: number; last: number }) {
    return new MarkedBlocks(doc, first, last);
  }

  override getBookmark(): SelectionBookmark {
    return new MarkedPlaces(this.first, this.last, this.caret);
  }
}
// The browser's own selection under it isn't shown.
MarkedBlocks.prototype.visible = false;
Selection.jsonID("blocks", MarkedBlocks);

/** Marked blocks by their places alone, which outlive the text they were made on. */
class MarkedPlaces implements SelectionBookmark {
  constructor(
    readonly first: number | null,
    readonly last: number | null,
    readonly caret: number | null,
    /** Where to go once neither is there any more. */
    readonly near: number = first ?? last ?? 0,
  ) {}

  map(mapping: Mappable): MarkedPlaces {
    const moved = (pos: number | null) => {
      if (pos === null) return null;
      const { pos: at, deletedAfter } = mapping.mapResult(pos);
      return deletedAfter ? null : at;
    };
    return new MarkedPlaces(
      moved(this.first),
      moved(this.last),
      this.caret === null ? null : mapping.map(this.caret),
      mapping.map(this.near),
    );
  }

  resolve(doc: Node): Selection {
    const there = [this.first, this.last].filter((pos) => pos !== null && startsBlock(doc, pos));
    const [first, last = first] = there as number[];
    if (first === undefined) return Selection.near(doc.resolve(this.near), -1);
    return new MarkedBlocks(doc, first, last, this.caret);
  }
}

/** Marks the block the caret is in, or all that the selected words are in. */
export function mark(tr: Transaction): boolean {
  const { doc, selection } = tr;
  const blocks = held(tr);
  if (!blocks) return false;
  const last = blockAt(doc, Math.max(blocks.from, selection.to - 1)) ?? blocks.from;
  const caret = selection instanceof TextSelection ? selection.head : null;
  tr.setSelection(new MarkedBlocks(doc, blockAt(doc, selection.from)!, last, caret));
  return true;
}

/** Gives the caret back: where it was, or at the end of what was marked. */
export function unmark(tr: Transaction): boolean {
  const { doc, selection } = tr;
  if (!(selection instanceof MarkedBlocks)) return false;
  const { caret, from, to } = selection;
  const inside = caret !== null && caret > from && caret < to;
  tr.setSelection(Selection.near(doc.resolve(inside ? caret : to), inside ? 1 : -1));
  return true;
}

/** The mark goes on to the next block up or down, or with `more` takes it too. */
export function markNext(tr: Transaction, by: -1 | 1, more: boolean): boolean {
  const { doc, selection } = tr;
  if (!(selection instanceof MarkedBlocks)) return false;
  const { first, last, from, to, caret } = selection;
  const all = blocksOf(doc);
  const below = (pos: number) => all.find((at) => at >= pos);
  const above = (pos: number) => all.findLast((at) => at < pos);
  let next: number | undefined;
  if (more) {
    // Towards the first one it gives a block back, and never jumps past that one.
    if (by > 0) {
      next = below(last + doc.nodeAt(last)!.nodeSize);
      if (last < first) next = Math.min(first, next ?? first);
    } else next = last > first ? Math.max(first, above(last) ?? first) : above(from);
  } else if (by > 0) {
    // From an item on to the items in it.
    next = all.includes(from) && first === last ? below(from + 1) : below(to);
  } else next = above(from);
  if (next === undefined) return true;
  tr.setSelection(more ? new MarkedBlocks(doc, first, next, caret) : new MarkedBlocks(doc, next));
  return true;
}

// ---------------------------------------------------------------- moving, adding, deleting

/** Puts the selection back after a change that `placed` says where its words went. */
function reselect(tr: Transaction, before: Selection, placed: (pos: number) => number): void {
  const { doc } = tr;
  if (before instanceof MarkedBlocks) {
    const caret = before.caret === null ? null : placed(before.caret);
    tr.setSelection(new MarkedBlocks(doc, placed(before.first), placed(before.last), caret));
  } else if (before instanceof NodeSelection) {
    tr.setSelection(NodeSelection.create(doc, placed(before.from)));
  } else if (before instanceof TextSelection) {
    tr.setSelection(TextSelection.create(doc, placed(before.anchor), placed(before.head)));
  }
}

/** The blocks, with the list around them if nothing else is in it: no list stays behind empty. */
function wholly(doc: Node, { from, to }: Held): Held {
  const $from = doc.resolve(from);
  const alone = isList($from.parent) && $from.parent.content.size === to - from;
  return alone ? { from: $from.before(), to: $from.after() } : { from, to };
}

/** Items as the list `into` has them: a checklist's have a box, the others don't. */
function itemsOf(into: Node, items: Fragment): Fragment {
  const type = into.firstChild!.type;
  const own: Node[] = [];
  items.forEach((item) => own.push(item.type === type ? item : type.create(null, item.content)));
  return Fragment.from(own);
}

/** Takes blocks to `at`, a place `landings` gives. Items that land outside a list keep one of their own. */
export function moveTo(tr: Transaction, { from, to }: Held, at: number): boolean {
  if (at >= from && at <= to) return false;
  const { doc, selection } = tr;
  const source = doc.resolve(from).parent;
  const $at = doc.resolve(at);
  let blocks = doc.slice(from, to).content;
  let landed = at;
  let inside = 0;
  if (isList($at.parent)) blocks = itemsOf($at.parent, blocks);
  else if (isList(source)) {
    // Beside a list like their own they go into it.
    if ($at.nodeBefore?.type === source.type) landed -= 1;
    else if ($at.nodeAfter?.type === source.type) landed += 1;
    else {
      blocks = Fragment.from(source.copy(blocks));
      inside = 1;
    }
  }
  if (landed >= from && landed <= to) return false;
  const steps = tr.steps.length;
  tr.insert(landed, blocks);
  const left = wholly(doc, { from, to });
  const mapped = tr.mapping.slice(steps);
  tr.delete(mapped.map(left.from), mapped.map(left.to, -1));
  const start = tr.mapping.slice(steps).map(landed, -1) + inside;
  const map = tr.mapping.slice(steps);
  reselect(tr, selection, (pos) => (pos >= from && pos < to ? start + pos - from : map.map(pos)));
  return true;
}

/** Where one place up or down is; past the end of their list, items leave it. */
function besides(doc: Node, { from, to }: Held, by: -1 | 1): number | null {
  const up = by < 0;
  const $edge = doc.resolve(up ? from : to);
  const next = up ? $edge.nodeBefore : $edge.nodeAfter;
  if (next) return $edge.pos + by * next.nodeSize;
  const { parent, depth } = $edge;
  if (!isList(parent)) return null;
  // Out of an item's own list they come to stand beside that item.
  if (depth > 1) return up ? $edge.before(depth - 1) : $edge.after(depth - 1);
  const $list = doc.resolve(up ? $edge.before() : $edge.after());
  const beside = up ? $list.nodeBefore : $list.nodeAfter;
  if (!beside) return null;
  // Two lists of a kind read as one, so they go past the nearest item.
  if (beside.type === parent.type) {
    return $list.pos + by * (1 + (up ? beside.lastChild! : beside.firstChild!).nodeSize);
  }
  return $list.pos + by * beside.nodeSize;
}

/** One place up or down, or false when there is none. */
export function moveBy(tr: Transaction, blocks: Held, by: -1 | 1): boolean {
  const at = besides(tr.doc, blocks, by);
  return at !== null && moveTo(tr, blocks, at);
}
export const canMove = (doc: Node, blocks: Held, by: -1 | 1): boolean =>
  besides(doc, blocks, by) !== null;

/** Where the blocks can be let go: between any two, and an item also in a list like its own. */
export function landings(doc: Node, { from, to }: Held): number[] {
  const $from = doc.resolve(from);
  const item = isList($from.parent) ? $from.nodeAfter!.type : null;
  /** Beside a list like its own an item lands in that list. */
  const beside = (list: Node | null) => item !== null && list?.type === $from.parent.type;
  const found: number[] = [];
  const look = (parent: Node, start: number) => {
    const own = item !== null && parent.firstChild?.type === item;
    parent.forEach((child, offset, index) => {
      const at = start + offset;
      const before = index > 0 ? parent.child(index - 1) : null;
      if (own || (parent === doc && !beside(child) && !beside(before))) found.push(at);
      const moved = at >= from && at < to;
      if (!moved && (isList(child) || isList(parent))) look(child, at + 1);
      if (index < parent.childCount - 1) return;
      if (own || (parent === doc && !beside(child))) found.push(at + child.nodeSize);
    });
  };
  look(doc, 0);
  return found;
}

export function duplicate(tr: Transaction, { from, to }: Held): void {
  tr.insert(to, tr.doc.slice(from, to).content);
}

export function remove(tr: Transaction, blocks: Held): void {
  const { from, to } = wholly(tr.doc, blocks);
  const { selection } = tr;
  if (to - from === tr.doc.content.size) {
    tr.replaceWith(from, to, tr.doc.type.schema.nodes["paragraph"]!.create());
  } else tr.delete(from, to);
  if (selection.from >= from && selection.from < to) {
    tr.setSelection(Selection.near(tr.doc.resolve(from), -1));
  }
}

/** Whether nothing is written in the block yet, and any kind can still come of it. */
export const isBare = (block: Node): boolean =>
  hasLines(block) && !block.type.spec.code && block.textContent === "" && block.childCount <= 1;

/** Puts the caret in a new line below the block at `at`; one without words is used as it is. */
export function addBelow(tr: Transaction, at: number): void {
  const { doc } = tr;
  const block = doc.nodeAt(at)!;
  let from = at;
  if (!isBare(block)) {
    from = at + block.nodeSize;
    const line = doc.type.schema.nodes["paragraph"]!.create();
    const list = isList(doc.resolve(at).parent);
    tr.insert(from, list ? block.type.create(null, line) : line);
  }
  tr.setSelection(Selection.near(tr.doc.resolve(from + 1)));
}

// ---------------------------------------------------------------- other kinds

/** One line of a block, taken out of its kind, with what is in the block under it. */
export interface Line {
  words: Fragment;
  inside: readonly Node[];
}

/** Makes blocks of a kind from lines. */
export type Make = (lines: readonly Line[], schema: Schema) => Node[];

/** The lines a block falls into, and the blocks in it that have none, as they are. */
function linesOf(block: Node): (Line | Node)[] {
  if (block.type.spec.code) {
    const { schema } = block.type;
    return block.textContent
      .split("\n")
      .map((words) => ({ words: Fragment.from(words ? schema.text(words) : null), inside: [] }));
  }
  if (block.isTextblock) return [{ words: block.content, inside: [] }];
  if (!hasLines(block)) return [block];
  const children = [...block.children];
  if (isList(block)) {
    return children.map((item) => ({
      words: item.firstChild!.content,
      inside: item.children.slice(1),
    }));
  }
  const [first, ...rest] = children;
  // An item.
  if (!block.type.isInGroup("block")) return [{ words: first!.content, inside: rest }];
  return children.flatMap(linesOf);
}

/** Two lists of a kind become one where something new meets what was there. */
function joined(blocks: readonly Node[], isNew: (block: Node) => boolean): Node[] {
  const all: Node[] = [];
  let lastIsNew = false;
  for (const block of blocks) {
    const before = all.at(-1);
    const fresh = isNew(block);
    if (before && isList(block) && before.type === block.type && (fresh || lastIsNew)) {
      all[all.length - 1] = before.copy(before.content.append(block.content));
      lastIsNew = true;
    } else {
      all.push(block);
      lastIsNew = fresh;
    }
  }
  return all;
}

/** What is left of a list, from one item up to another: nothing, when none is there. */
function part(list: Node, from: number, to?: number): Node[] {
  const items = list.children.slice(from, to);
  return items.length > 0 ? [list.copy(Fragment.from(items))] : [];
}

/**
 * Puts blocks in the place of others. In a list, other items can stand in it;
 * what isn't an item goes to the text itself, and the lists around it are split there.
 */
function replaceBlocks(tr: Transaction, { from, to }: Held, blocks: readonly Node[]): void {
  const { doc, selection } = tr;
  const $from = doc.resolve(from);
  let { depth } = $from;
  let first = $from.index();
  let last = doc.resolve(to).index();
  let placed: Node[] = [...blocks];
  if (isList($from.parent)) {
    placed = [...part($from.parent, 0, first), ...placed, ...part($from.parent, last)];
    depth -= 1;
    first = $from.index(depth);
    last = first + 1;
    // Out of each item above, which keeps what stands before, up to the text.
    while (depth > 0 && !blocks.every(isList)) {
      const item = $from.node(depth);
      const list = $from.node(depth - 1);
      const [kept, ...rest] = [
        item.copy(Fragment.from(item.children.slice(0, first))),
        ...item.children.slice(last),
      ];
      const at = $from.index(depth - 1);
      // What stood before in its own list stays in the item.
      const stays = placed[0] !== blocks[0] ? [placed.shift()!] : [];
      const above = kept!.copy(kept!.content.append(Fragment.from(stays)));
      placed = [
        list.copy(Fragment.from([...list.children.slice(0, at), above])),
        ...placed,
        ...rest,
        ...part(list, at + 1),
      ];
      depth -= 2;
      first = $from.index(depth);
      last = first + 1;
    }
  }
  const parent = $from.node(depth);
  const fresh = new Set(placed);
  const all = joined(
    [...parent.children.slice(0, first), ...placed, ...parent.children.slice(last)],
    (block) => fresh.has(block),
  );
  replaceChildren(tr, parent, $from.start(depth), all);
  followWords(tr, doc, selection, { from, to });
}

const size = (nodes: readonly Node[]) => nodes.reduce((sum, { nodeSize }) => sum + nodeSize, 0);

/** Changes only the children that are others now, so that what others type beside them stays. */
function replaceChildren(
  tr: Transaction,
  parent: Node,
  start: number,
  children: readonly Node[],
): void {
  const before = parent.children;
  let same = 0;
  while (same < before.length && before[same] === children[same]) same += 1;
  let sameEnd = 0;
  while (
    sameEnd < Math.min(before.length, children.length) - same &&
    before.at(-1 - sameEnd) === children.at(-1 - sameEnd)
  ) {
    sameEnd += 1;
  }
  const from = start + size(before.slice(0, same));
  const to = start + size(before.slice(0, before.length - sameEnd));
  tr.replaceWith(from, to, children.slice(same, children.length - sameEnd));
}

/** Where each line of text starts and ends; code has several in one block. */
function textLines(doc: Node): Held[] {
  const found: Held[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let from = pos + 1;
    const lengths = node.type.spec.code
      ? node.textContent.split("\n").map(({ length }) => length)
      : [node.content.size];
    for (const length of lengths) {
      found.push({ from, to: from + length });
      from += length + 1;
    }
    return false;
  });
  return found;
}

/** Puts the selection on the words it was on: blocks change around them, but their lines keep their order. */
function followWords(tr: Transaction, before: Node, selection: Selection, blocks: Held): void {
  const [old, now] = [textLines(before), textLines(tr.doc)];
  const placed = (pos: number) => {
    const line = old.findLastIndex(({ from }) => from <= pos);
    const { from, to } = now[Math.min(Math.max(line, 0), now.length - 1)]!;
    return Math.min(from + (line < 0 ? 0 : pos - old[line]!.from), to);
  };
  if (selection instanceof TextSelection) {
    tr.setSelection(TextSelection.create(tr.doc, placed(selection.anchor), placed(selection.head)));
  } else if (selection instanceof MarkedBlocks && selection.from === blocks.from) {
    const lines = old.filter(({ from }) => from > blocks.from && from < blocks.to);
    if (lines.length === 0) return;
    const [top, end] = [lines[0]!, lines.at(-1)!].map(({ from }) => blockAt(tr.doc, placed(from))!);
    const up = selection.last < selection.first;
    const caret = selection.caret === null ? null : placed(selection.caret);
    tr.setSelection(
      up ? new MarkedBlocks(tr.doc, end!, top, caret) : new MarkedBlocks(tr.doc, top!, end, caret),
    );
  }
}

/** Makes the blocks' lines into another kind. What has no lines, a divider say, stays. */
export function turnInto(tr: Transaction, blocks: Held, make: Make): void {
  const { schema } = tr.doc.type;
  const made: Node[] = [];
  let lines: Line[] = [];
  const flush = () => {
    if (lines.length > 0) made.push(...make(lines, schema));
    lines = [];
  };
  for (const block of tr.doc.slice(blocks.from, blocks.to).content.content) {
    for (const each of linesOf(block)) {
      if ("words" in each) lines.push(each);
      else {
        flush();
        made.push(each);
      }
    }
  }
  flush();
  replaceBlocks(tr, blocks, made);
}

/**
 * Puts a block of its own in: in place of one without words, else below it. The
 * caret goes into it, or on under one that has no text.
 */
export function put(tr: Transaction, blocks: Held, block: Node): void {
  const { doc } = tr;
  const there = doc.slice(blocks.from, blocks.to).content;
  const bare = there.childCount === 1 && isBare(there.firstChild!);
  replaceBlocks(tr, bare ? blocks : { from: blocks.to, to: blocks.to }, [block]);
  let start = 0;
  tr.doc.forEach((node, offset) => {
    if (node === block) start = offset;
  });
  const end = start + block.nodeSize;
  if (!tr.doc.resolve(end).nodeAfter?.isTextblock) {
    tr.insert(end, doc.type.schema.nodes["paragraph"]!.create());
  }
  tr.setSelection(Selection.near(tr.doc.resolve((isSolid(block) ? end : start) + 1)));
}

/** The kinds of the blocks, each with the list it is in. */
export function kindsIn(doc: Node, { from, to }: Held): { block: Node; list: Node | null }[] {
  const { parent } = doc.resolve(from);
  const found: { block: Node; list: Node | null }[] = [];
  const add = (block: Node, list: Node | null) => {
    if (isList(block)) block.forEach((item) => add(item, block));
    else found.push({ block, list });
  };
  for (const block of doc.slice(from, to).content.content)
    add(block, isList(parent) ? parent : null);
  return found;
}
