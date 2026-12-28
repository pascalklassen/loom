// Two documents as one, with what was added and what was removed marked: how an
// old Version shows what it changed. A block that stayed the same kind is
// compared word by word; any other is one that went and one that came.

import { Fragment, type Node } from "@tiptap/pm/model";
import { align, gapsOf } from "./align.ts";
import { isAlike, isSpace, tokensOf, wordsOf } from "./words.ts";

export interface ChangeMark {
  kind: "added" | "removed";
  from: number;
  to: number;
  /** Whether it is a block, whole, and not words in one. */
  block: boolean;
}

export interface MarkedDoc {
  /** What is there after, and before it at each place what isn't any more. */
  doc: Node;
  marks: ChangeMark[];
}

export function markedChanges(before: Node, after: Node): MarkedDoc {
  const marked = merged(before, after, true);
  if (fits(marked.doc)) return marked;
  // What went and what came can't stand together in there, so its blocks do.
  return merged(before, after, false);
}

function fits(doc: Node): boolean {
  try {
    doc.check();
    return true;
  } catch {
    return false;
  }
}

/** One thing in the merged content, with the marks in it by their place in it. */
interface Piece {
  node: Node;
  kind: ChangeMark["kind"] | null;
  marks: ChangeMark[];
}

const same = (node: Node): Piece => ({ node, kind: null, marks: [] });
const removed = (node: Node): Piece => ({ node, kind: "removed", marks: [] });
const added = (node: Node): Piece => ({ node, kind: "added", marks: [] });

function merged(before: Node, after: Node, deep: boolean): MarkedDoc {
  const pieces = before.inlineContent
    ? words(wordsOf(before), wordsOf(after), (one, other) => one.eq(other), isSpace)
    : blocks([...before.children], [...after.children], deep);
  const marks: ChangeMark[] = [];
  let at = 0;
  for (const { node, kind, marks: inside } of pieces) {
    const to = at + node.nodeSize;
    const last = marks.at(-1);
    if (kind && last && !node.isBlock && last.kind === kind && last.to === at) last.to = to;
    else if (kind) marks.push({ kind, from: at, to, block: node.isBlock });
    for (const mark of inside) {
      marks.push({ ...mark, from: at + 1 + mark.from, to: at + 1 + mark.to });
    }
    at = to;
  }
  return { doc: after.copy(Fragment.from(pieces.map(({ node }) => node))), marks };
}

function blocks(before: readonly Node[], after: readonly Node[], deep: boolean): Piece[] {
  const equal = align(before, after, (one, other) => one.eq(other));
  const pieces: Piece[] = [];
  let kept = 0;
  const keepUntil = (at: number) => {
    pieces.push(...after.slice(kept, at).map(same));
  };
  for (const { a, b } of gapsOf(equal, [before.length, after.length])) {
    keepUntil(b[0]);
    kept = b[1];
    const [old, next] = [before.slice(...a), after.slice(...b)];
    const pairs = deep ? align(old, next, isAlike) : [];
    let [gone, come] = [0, 0];
    for (const [i, j] of [...pairs, [old.length, next.length] as const]) {
      pieces.push(...old.slice(gone, i).map(removed), ...next.slice(come, j).map(added));
      if (i < old.length && j < next.length) {
        const { doc: node, marks } = merged(old[i]!, next[j]!, deep);
        pieces.push({ node, kind: null, marks });
      }
      [gone, come] = [i + 1, j + 1];
    }
  }
  keepUntil(after.length);
  return pieces;
}

/** What stayed, went and came. A space alone between two changes goes with them. */
function words<T>(
  before: readonly T[],
  after: readonly T[],
  equal: (one: T, other: T) => boolean,
  space: (word: T) => boolean,
): { node: T; kind: ChangeMark["kind"] | null; marks: ChangeMark[] }[] {
  const all = align(before, after, equal);
  const pairs = all.filter(([, at], index) => {
    if (!space(after[at]!)) return true;
    const [previous, next] = [all[index - 1], all[index + 1]];
    const [a, b] = all[index]!;
    const changedBefore = previous ? previous[0] < a - 1 || previous[1] < b - 1 : a + b > 0;
    const changedAfter = next
      ? next[0] > a + 1 || next[1] > b + 1
      : a + 1 < before.length || b + 1 < after.length;
    return !(changedBefore && changedAfter);
  });
  const pieces: { node: T; kind: ChangeMark["kind"] | null; marks: ChangeMark[] }[] = [];
  const put = (kind: ChangeMark["kind"] | null, nodes: readonly T[]) =>
    pieces.push(...nodes.map((node) => ({ node, kind, marks: [] })));
  let kept = 0;
  for (const { a, b } of gapsOf(pairs, [before.length, after.length])) {
    put(null, after.slice(kept, b[0]));
    put("removed", before.slice(...a));
    put("added", after.slice(...b));
    kept = b[1];
  }
  put(null, after.slice(kept));
  return pieces;
}

/** The same for one line, such as a title: its words in runs. */
export function changedWords(
  before: string,
  after: string,
): { text: string; kind: ChangeMark["kind"] | null }[] {
  const runs: { text: string; kind: ChangeMark["kind"] | null }[] = [];
  const pieces = words(
    tokensOf(before),
    tokensOf(after),
    (one, other) => one === other,
    (word) => word.trim() === "",
  );
  for (const { node: text, kind } of pieces) {
    const last = runs.at(-1);
    if (last?.kind === kind) last.text += text;
    else runs.push({ text, kind });
  }
  return runs;
}
