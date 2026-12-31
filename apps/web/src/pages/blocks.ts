// What can be done to the blocks of a Page's text, apart from how it looks: find
// the block at a place, mark, move, turn into another kind, duplicate and delete.
// A block is what stands directly in the text, in a section that folds, in a column or in a tab,
// or one item of a list with all that is in it. Every change is made on a transaction, and leaves the selection
// on the words it was on.

import { columnParts, headingLevelOf, isCard, ownWidths, saysBreak, widthsLike } from "@loom/pages";
import {
  Fragment,
  NodeRange,
  Slice,
  type Node,
  type ResolvedPos,
  type Schema,
} from "@tiptap/pm/model";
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

export const isList = (node: Node): boolean => node.type.isInGroup("list");

/** What holds blocks as the text itself does. */
const holders = new Set(["doc", "fold", "column", "tab", "styled", "synced", "card"]);
export const holdsBlocks = (node: Node): boolean => holders.has(node.type.name);
/** Holds lines and lists, and is one block with its lines; an item in it is a block of its own. */
export const isBox = ({ type }: Node): boolean =>
  type.name === "blockquote" || type.name === "callout";
export const fitsInBox = (block: Node): boolean => isList(block) || block.type.name === "paragraph";
/** Columns or tabs: a block that holds nothing but its parts, each of which holds blocks. */
const isInParts = ({ type }: Node): boolean => type.name === "columns" || type.name === "tabs";
const isPart = ({ type }: Node): boolean => type.name === "column" || type.name === "tab";
export const isColumn = ({ type }: Node): boolean => type.name === "column";
/** Blocks in a box that a look of the Page draws. */
const isStyled = ({ type }: Node): boolean => type.name === "styled";
/** Around blocks, and nothing more: such a box, a card, or what holds those that stand in other Pages too. */
const isAroundThem = (node: Node): boolean =>
  isStyled(node) || isCard(node) || node.type.name === "synced";
const isTitle = ({ type }: Node): boolean => type.name === "foldTitle";
/** How many of its children come before the blocks: a section's title does. */
const beforeBlocks = ({ type }: Node): number => (type.name === "fold" ? 1 : 0);

/** A block without words that the caret can't stand in, such as a divider. */
export const isSolid = (node: Node): boolean => node.isAtom && !node.isText;

/** Whether a block is made of lines, so that it can be turned into another kind. A table isn't, nor are columns and tabs, or a box around blocks. */
export const hasLines = (node: Node): boolean =>
  !isSolid(node) &&
  node.type.spec["tableRole"] === undefined &&
  !isInParts(node) &&
  !isAroundThem(node);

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
    // A section's title is the section's own.
    if (isTitle(child)) return start;
    if (holdsBlocks(parent) || isList(parent)) {
      if (!isList(child)) start = at;
    } else if (!isInParts(parent) && !isList(child)) return start;
    if (!inside) return start ?? at;
  }
}

/**
 * Where each block starts, from top to bottom; what is in an item, a section, columns or tabs
 * comes after it. Not what is in a section or a tab that is `shut`.
 */
export function blocksOf(doc: Node, shut: (at: number) => boolean = () => false): number[] {
  const found: number[] = [];
  doc.descendants((node, pos, parent) => {
    if (isList(node)) return true;
    if (parent && isInParts(parent)) return node.type.name === "column" || !shut(pos);
    const isBlock = parent !== null && !isTitle(node) && (holdsBlocks(parent) || isList(parent));
    if (isBlock) found.push(pos);
    if (node.type.name === "fold") return isBlock && !shut(pos);
    return isBlock && (isInParts(node) || isAroundThem(node) || isBox(node) || isList(parent));
  });
  return found;
}

/** The innermost block with this place in it that `is` one, or null. */
export function around(doc: Node, pos: number, is: string): number | null {
  const $pos = doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === is) return $pos.before(depth);
  }
  return null;
}

/** The boxes around the block at `pos`, by where they start, from the inside out: all that may have an edge and room in it. */
export function boxesAround(doc: Node, pos: number): number[] {
  const $pos = doc.resolve(pos);
  const found: number[] = [];
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    const isOne = isBox(node) || isAroundThem(node) || isInParts(node) || isColumn(node);
    if (isOne) found.push($pos.before(depth));
  }
  return found;
}

/** The block that the one at `$at` is in: an item, a section, columns or tabs, or the list if no item is around it. */
function outwards($at: ResolvedPos): ResolvedPos {
  const { depth, parent } = $at;
  const isWithin = isList(parent) ? !holdsBlocks($at.node(depth - 1)) : isPart(parent);
  return $at.doc.resolve($at.before(isWithin ? depth - 1 : depth));
}

/** The blocks from one to the other, as far out as both are side by side. */
function cover(doc: Node, anchor: number, head: number): Held & { head: number } {
  let $anchor = doc.resolve(anchor);
  let $head = doc.resolve(head);
  while (!$anchor.sameParent($head)) {
    if ($anchor.depth >= $head.depth) $anchor = outwards($anchor);
    else $head = outwards($head);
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

/**
 * What becomes a list: in a quote or a callout the lines the selection is in, which stay in
 * there, and everywhere else what is `held`.
 */
export function heldForList(text: Text): Held | null {
  const { $from, $to } = text.selection;
  const inLines =
    text.selection instanceof TextSelection &&
    isBox($from.node(-1) ?? text.doc) &&
    $to.depth === $from.depth &&
    $from.before(-1) === $to.before(-1);
  return inLines ? { from: $from.before(), to: $to.after() } : held(text);
}

// ---------------------------------------------------------------- marked blocks

const startsBlock = (doc: Node, pos: number): boolean => {
  const { parent, nodeAfter } = doc.resolve(pos);
  return nodeAfter !== null && !isTitle(nodeAfter) && (holdsBlocks(parent) || isList(parent));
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

/** Marks on from what is marked, or from the block the caret is in, to the one at `at`. */
export function markTo(tr: Transaction, at: number): boolean {
  if (!(tr.selection instanceof MarkedBlocks) && !mark(tr)) return false;
  const { first, caret } = tr.selection as MarkedBlocks;
  tr.setSelection(new MarkedBlocks(tr.doc, first, at, caret));
  return true;
}

/** Marks all that the selected words are in, when that is more than the block at `at`, which is among it. */
export function markAround(tr: Transaction, at: number): boolean {
  const { doc, selection } = tr;
  if (!(selection instanceof TextSelection) || selection.empty) return false;
  const all = held(tr);
  if (!all || at < all.from || at >= all.to) return false;
  if (at === all.from && doc.nodeAt(at)!.nodeSize === all.to - all.from) return false;
  return mark(tr);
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
export function markNext(
  tr: Transaction,
  by: -1 | 1,
  more: boolean,
  shut?: (at: number) => boolean,
): boolean {
  const { doc, selection } = tr;
  if (!(selection instanceof MarkedBlocks)) return false;
  const { first, last, from, to, caret } = selection;
  const all = blocksOf(doc, shut);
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
    // From an item on to the items in it, and into a section or columns.
    next = all.includes(from) && first === last ? below(from + 1) : below(to);
  } else next = above(from);
  if (next === undefined) return true;
  tr.setSelection(more ? new MarkedBlocks(doc, first, next, caret) : new MarkedBlocks(doc, next));
  return true;
}

// ---------------------------------------------------------------- moving, adding, deleting

/** Puts the selection back after a change that `placed` says where its words went. */
export function reselect(
  tr: Transaction,
  before: Selection,
  placed: (pos: number) => number,
): void {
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
export function wholly(doc: Node, { from, to }: Held): Held {
  const $from = doc.resolve(from);
  const alone = isList($from.parent) && $from.parent.content.size === to - from;
  return alone ? { from: $from.before(), to: $from.after() } : { from, to };
}

/** Takes blocks away. What holds blocks is left with an empty line when these were all of them. */
function take(tr: Transaction, from: number, to: number): void {
  const $from = tr.doc.resolve(from);
  const { parent } = $from;
  const areAll =
    (holdsBlocks(parent) || isBox(parent)) &&
    $from.index() === beforeBlocks(parent) &&
    to === $from.end();
  if (areAll) tr.replaceWith(from, to, tr.doc.type.schema.nodes["paragraph"]!.create());
  else tr.delete(from, to);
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
  take(tr, mapped.map(left.from), mapped.map(left.to, -1));
  const start = tr.mapping.slice(steps).map(landed, -1) + inside;
  const map = tr.mapping.slice(steps);
  reselect(tr, selection, (pos) => (pos >= from && pos < to ? start + pos - from : map.map(pos)));
  return true;
}

/** Past a block that starts or ends at `edge`; into it, if it holds blocks itself. */
function past(edge: number, next: Node, by: -1 | 1): number {
  if (isAroundThem(next)) return edge + by;
  const fold = next.type.name === "fold";
  if (!fold && !isInParts(next)) return edge + by * next.nodeSize;
  if (by < 0) return edge - (fold ? 1 : 2);
  return edge + (fold ? 1 + next.firstChild!.nodeSize : 2);
}

/** Where one place up or down is; past the end of their list, section or column, blocks leave it. */
function besides(doc: Node, { from, to }: Held, by: -1 | 1): number | null {
  const up = by < 0;
  const $edge = doc.resolve(up ? from : to);
  const next = up ? $edge.nodeBefore : $edge.nodeAfter;
  const { parent, depth } = $edge;
  if (next && !isTitle(next)) {
    return holdsBlocks(parent) ? past($edge.pos, next, by) : $edge.pos + by * next.nodeSize;
  }
  if (depth === 0) return null;
  const out = (of: number) => (up ? $edge.before(of) : $edge.after(of));
  if (holdsBlocks(parent) || isBox(parent)) {
    if (!isPart(parent)) return out(depth);
    // On to the next column, or out of the last one.
    const $column = doc.resolve(out(depth));
    const other = up ? $column.nodeBefore : $column.nodeAfter;
    return other ? $column.pos + by : out(depth - 1);
  }
  // Out of an item's own list they come to stand beside that item.
  const holder = $edge.node(depth - 1);
  if (!holdsBlocks(holder) && !isBox(holder))
    return up ? $edge.before(depth - 1) : $edge.after(depth - 1);
  const $list = doc.resolve(up ? $edge.before() : $edge.after());
  const beside = up ? $list.nodeBefore : $list.nodeAfter;
  if (!beside || isTitle(beside)) return besides(doc, { from: $list.pos, to: $list.pos }, by);
  // Two lists of a kind read as one, so they go past the nearest item.
  if (beside.type === parent.type) {
    return $list.pos + by * (1 + (up ? beside.lastChild! : beside.firstChild!).nodeSize);
  }
  return past($list.pos, beside, by);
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
      const holds = holdsBlocks(parent) && !isTitle(child);
      if (own || (holds && !beside(child) && !beside(before))) found.push(at);
      const moved = at >= from && at < to;
      const goesOn =
        isList(child) ||
        isList(parent) ||
        isInParts(parent) ||
        (holds && (holdsBlocks(child) || isInParts(child) || isBox(child)));
      if (!moved && goesOn) look(child, at + 1);
      if (index < parent.childCount - 1) return;
      if (own || (holds && !beside(child))) found.push(at + child.nodeSize);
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
  take(tr, from, to);
  if (selection.from >= from && selection.from < to) {
    const { nodeAfter } = tr.doc.resolve(from);
    const isOnly = nodeAfter?.isTextblock && nodeAfter.content.size === 0;
    tr.setSelection(Selection.near(tr.doc.resolve(from), isOnly ? 1 : -1));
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
  /** The item it is, and the list that one is in, when that list was not all there was. */
  item?: { node: Node; list: Node };
}

/** Makes blocks of a kind from lines. */
export type Make = (lines: readonly Line[], schema: Schema) => Node[];

/** Makes one block that holds others as they are; items come in their list. */
export type Gather = (blocks: readonly Node[], schema: Schema) => Node;

/** Changes a block that differs from a kind in little, where it stands; false for any other. */
export type Alter = (tr: Transaction, blocks: Held) => boolean;

/** A heading alone with all that stands under it, down to the next one that isn't smaller. */
function withWhatIsUnder(doc: Node, { from, to }: Held): Held {
  const $from = doc.resolve(from);
  const { nodeAfter: heading, parent } = $from;
  if (heading?.type.name !== "heading" || from + heading.nodeSize !== to) return { from, to };
  const level = headingLevelOf(heading)!;
  let end = to;
  for (const next of parent.children.slice($from.index() + 1)) {
    const other = headingLevelOf(next.type.name === "fold" ? next.firstChild! : next);
    if (other !== null && other <= level) break;
    end += next.nodeSize;
  }
  return { from, to: end };
}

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
      item: { node: item, list: block },
    }));
  }
  const [first, ...rest] = children;
  // An item, or a section with its title.
  if (!block.type.isInGroup("block") || holdsBlocks(block))
    return [{ words: first!.content, inside: rest }];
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

/** The blocks by themselves, as a text can hold them: items in a list like their own. */
export function nodesOf(doc: Node, { from, to }: Held): Node[] {
  const { parent } = doc.resolve(from);
  const { content } = doc.slice(from, to);
  return isList(parent) ? [parent.copy(content)] : [...content.content];
}

/** Puts one line with this in it in the place of blocks; in a list that is an item, as the first was. */
export function leaveInPlace(tr: Transaction, { from, to }: Held, what: Node): void {
  const $from = tr.doc.resolve(from);
  const line = tr.doc.type.schema.nodes["paragraph"]!.create(null, what);
  tr.replaceWith(
    from,
    to,
    isList($from.parent) ? $from.nodeAfter!.copy(Fragment.from(line)) : line,
  );
}

/** What is left of a list, from one item up to another: nothing, when none is there. */
function part(list: Node, from: number, to?: number): Node[] {
  const items = list.children.slice(from, to);
  return items.length > 0 ? [list.copy(Fragment.from(items))] : [];
}

/** A quote or a callout around what it can hold of this, in several where something can't be in it. */
function outOfBox(box: Node, inside: readonly Node[], blocks: readonly Node[]): Node[] {
  // Those that are put in stay together.
  const goOut = new Set(blocks.every(fitsInBox) ? [] : blocks);
  const all: Node[] = [];
  let open = false;
  for (const each of inside) {
    const fits = fitsInBox(each) && !goOut.has(each);
    if (!fits) all.push(each);
    else if (open) all[all.length - 1] = box.copy(all.at(-1)!.content.addToEnd(each));
    else all.push(box.copy(Fragment.from(each)));
    open = fits;
  }
  return all;
}

/**
 * Puts blocks in the place of others. In a list, other items can stand in it;
 * what isn't an item goes to what holds the list, and the lists around it are split there,
 * as is a quote or a callout around what it can't hold.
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
  }
  const parentTakes = (holder: Node) =>
    holdsBlocks(holder) || (isBox(holder) ? placed.every(fitsInBox) : blocks.every(isList));
  while (!parentTakes($from.node(depth))) {
    const holder = $from.node(depth);
    if (isBox(holder)) {
      const inside = [
        ...holder.children.slice(0, first),
        ...placed,
        ...holder.children.slice(last),
      ];
      placed = outOfBox(holder, inside, blocks);
      depth -= 1;
    } else {
      // Out of each item above, which keeps what stands before.
      const list = $from.node(depth - 1);
      const [kept, ...rest] = [
        holder.copy(Fragment.from(holder.children.slice(0, first))),
        ...holder.children.slice(last),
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
    }
    first = $from.index(depth);
    last = first + 1;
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

/** Where each line of text starts and ends; a block has several where it has breaks, or is code. */
function textLines(doc: Node): Held[] {
  const found: Held[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let from = pos + 1;
    const lengths = node
      .textBetween(0, node.content.size, "", (leaf) => saysBreak(leaf) || "\ufffc")
      .split("\n")
      .map(({ length }) => length);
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

/** Makes the blocks' lines into another kind, or gathers the blocks in it. What has no lines, a divider say, stays. */
export function turnInto(
  tr: Transaction,
  blocks: Held,
  { make, gather, alter }: { make: Make; gather?: Gather; alter?: Alter },
): void {
  const { schema } = tr.doc.type;
  if (alter?.(tr, blocks)) return;
  if (gather) {
    const all = withWhatIsUnder(tr.doc, blocks);
    replaceBlocks(tr, all, [gather(nodesOf(tr.doc, all), schema)]);
    return;
  }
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
  tr.doc.descendants((node, pos) => {
    if (node === block) start = pos;
    return !node.isTextblock;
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

// ---------------------------------------------------------------- looks

/** The box that the blocks are in, or are, by where it starts. */
export function styledAround(doc: Node, { from, to }: Held): number | null {
  const node = doc.nodeAt(from);
  return node && isStyled(node) && from + node.nodeSize === to ? from : around(doc, from, "styled");
}

/** Gives the blocks a look of the Page's, by its name, or none. In a box already, it is all of that. */
export function giveLook(tr: Transaction, blocks: Held, look: string | null): void {
  const { doc } = tr;
  const box = styledAround(doc, blocks);
  if (box !== null) {
    if (look !== null) {
      tr.setNodeAttribute(box, "look", look);
      return;
    }
    unboxed(tr, box);
    return;
  }
  if (look !== null) boxed(tr, blocks, "styled", { look });
}

/** Puts a box around blocks. Says where it starts. */
export function boxed(
  tr: Transaction,
  { from, to }: Held,
  name: string,
  attrs: Record<string, string> | null = null,
): number {
  const { doc } = tr;
  // An item goes with its list, a line with its callout.
  let [$from, $to] = [doc.resolve(from), doc.resolve(to)];
  while (!holdsBlocks($from.parent)) {
    $to = doc.resolve($from.after());
    $from = doc.resolve($from.before());
  }
  const type = doc.type.schema.nodes[name]!;
  tr.wrap(new NodeRange($from, $to, $from.depth), [{ type, attrs }]);
  return $from.pos;
}

/** Takes the box that starts at `at` away, and leaves what is in it. */
export function unboxed(tr: Transaction, at: number): void {
  const $in = tr.doc.resolve(at + 1);
  tr.lift(new NodeRange($in, tr.doc.resolve($in.end()), $in.depth), $in.depth - 1);
}

// ---------------------------------------------------------------- cards

/** The card that the blocks are in, or are, by where it starts. */
export function cardAround(doc: Node, { from, to }: Held): number | null {
  const node = doc.nodeAt(from);
  return isCard(node) && from + node!.nodeSize === to ? from : around(doc, from, "card");
}

// ---------------------------------------------------------------- columns

/** Another column at the end, with the caret in it. */
export function addColumn(tr: Transaction, columns: number): void {
  const { nodes } = tr.doc.type.schema;
  const node = tr.doc.nodeAt(columns)!;
  const end = columns + node.nodeSize - 1;
  // It is as wide as they are on average, and they stay as they are to each other.
  const widths = ownWidths(node);
  if (widths) {
    const own = widthsLike([...widths, columnParts / widths.length]);
    tr.setNodeAttribute(columns, "widths", own);
  }
  tr.insert(end, nodes["column"]!.create(null, nodes["paragraph"]!.create()));
  tr.setSelection(Selection.near(tr.doc.resolve(end + 1)));
}

const isEmpty = (column: Node): boolean => column.childCount === 1 && isBare(column.firstChild!);

/** What is in the columns one under the other, without those that are empty. */
export function stackColumns(tr: Transaction, columns: number): void {
  const { doc, selection } = tr;
  const node = doc.nodeAt(columns)!;
  const blocks: Node[] = [];
  const runs: { from: number; to: number; by: number }[] = [];
  let at = columns;
  node.forEach((column, offset) => {
    if (isEmpty(column)) return;
    const from = columns + 1 + offset + 1;
    runs.push({ from, to: from + column.content.size, by: at - from });
    blocks.push(...column.children);
    at += column.content.size;
  });
  if (blocks.length === 0) blocks.push(doc.type.schema.nodes["paragraph"]!.create());
  tr.replaceWith(columns, columns + node.nodeSize, blocks);
  const has = ({ from, to }: Held) => runs.find((run) => from >= run.from && to <= run.to);
  const run = has(selection);
  if (run) reselect(tr, selection, (pos) => pos + run.by);
  else tr.setSelection(Selection.near(tr.doc.resolve(columns)));
}

/** Takes the column at `at` away, with what is in it; one that is left is no column any more. */
export function removeColumn(tr: Transaction, at: number): void {
  const $at = tr.doc.resolve(at);
  const [columns, index] = [$at.before(), $at.index()];
  const node = $at.parent;
  const end = at + node.child(index).nodeSize;
  if (node.childCount > 2) {
    const widths = ownWidths(node);
    if (widths) tr.setNodeAttribute(columns, "widths", widthsLike(widths.toSpliced(index, 1)));
    tr.delete(at, end);
    tr.setSelection(Selection.near(tr.doc.resolve(at), index > 0 ? -1 : 1));
    return;
  }
  const { content } = node.child(1 - index);
  tr.replaceWith(columns, columns + node.nodeSize, content);
  // Where the column was: at the end of the one before it, or at the start of the one after.
  tr.setSelection(
    index > 0
      ? Selection.near(tr.doc.resolve(columns + content.size), -1)
      : Selection.near(tr.doc.resolve(columns)),
  );
}
