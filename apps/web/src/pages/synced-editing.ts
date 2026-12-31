// Synced blocks in the editor (docs/adr/0021-a-synced-block-stands-in-full-in-every-page.md):
// making one, copying it for another Page, and ending that. The server carries what is written
// in one to the other Pages; here the same block standing twice in this text is kept the same
// with each letter, so that it is so without a connection too.

import { evened, stepsBetween, syncedIdOf } from "@loom/pages";
import { Extension } from "@tiptap/core";
import { Fragment, Slice, type Node } from "@tiptap/pm/model";
import { Plugin, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { copyText } from "../shell/copy-text.ts";
import { act } from "./block-editing.ts";
import { around, boxed, unboxed, type Held } from "./blocks.ts";

const synced = "synced";

/** The synced block that the blocks are in, or are, by where it starts. */
export function syncedAround(doc: Node, { from, to }: Held): number | null {
  const node = doc.nodeAt(from);
  const isIt = syncedIdOf(node) !== null && from + node!.nodeSize === to;
  return isIt ? from : around(doc, from, synced);
}

/** Puts it on the clipboard. Pasted, it is the same block, in another Page as in this one. */
export function copySynced(view: EditorView, at: number): void {
  const block = view.state.doc.nodeAt(at)!;
  const { dom, text } = view.serializeForClipboard(new Slice(Fragment.from(block), 0, 0));
  copyText(text, "syncedBlock", dom.innerHTML);
}

/** Makes the held blocks a synced one, on the clipboard for where it is to stand as well. */
export function sync(view: EditorView): void {
  let at: number | null = null;
  act(view, (tr, blocks) => {
    at = boxed(tr, blocks, synced, { id: globalThis.crypto.randomUUID() });
  });
  if (at !== null) copySynced(view, at);
}

/** Its blocks stay in this Page as they are, and are no longer changed with the others. */
export const stopSyncing = (view: EditorView, at: number): void =>
  act(view, (tr) => unboxed(tr, at));

/** The same block in several places of this text says the same after a change made here. */
function evenOut(
  changes: readonly Transaction[],
  before: EditorState,
  { doc, tr }: EditorState,
): Transaction | null {
  const typed = changes.filter(({ docChanged }) => docChanged);
  // What comes from the server is so already.
  if (typed.every((each) => each.getMeta("addToHistory") === false)) return null;
  const steps = typed.flatMap((each) => each.steps);
  const { text } = evened({ before: before.doc, steps, after: doc });
  if (text === doc) return null;
  for (const step of stepsBetween(doc, text)) tr.step(step);
  return tr;
}

/** Marks the one that the caret is in, for page.css: it has no other way to know. */
function caretIn({ doc, selection }: EditorState): DecorationSet | null {
  const at = around(doc, selection.from, synced);
  if (at === null) return null;
  const to = at + doc.nodeAt(at)!.nodeSize;
  return DecorationSet.create(doc, [Decoration.node(at, to, { "data-caret-in": "" })]);
}

/**
 * What is copied out of one, but not the whole of it, is only words and blocks: as a piece of
 * the synced block it would say something else than that.
 */
export function withoutPieces({ content, openStart, openEnd }: Slice): Slice {
  const [blocks, start, end] = opened(content, openStart, openEnd);
  return new Slice(blocks, start, end);
}

function opened(content: Fragment, start: number, end: number): [Fragment, number, number] {
  const all: Node[] = [];
  let [openStart, openEnd] = [0, 0];
  for (const [index, node] of content.content.entries()) {
    const from = index === 0 ? start : 0;
    const to = index === content.childCount - 1 ? end : 0;
    if ((from === 0 && to === 0) || node.isTextblock || node.isLeaf) {
      all.push(node);
      if (from > 0) openStart = from;
      if (to > 0) openEnd = to;
      continue;
    }
    const [inside, first, last] = opened(node.content, Math.max(from - 1, 0), Math.max(to - 1, 0));
    const isPiece = syncedIdOf(node) !== null;
    if (isPiece) all.push(...inside.content);
    else all.push(node.copy(inside));
    if (from > 0) openStart = first + (isPiece ? 0 : 1);
    if (to > 0) openEnd = last + (isPiece ? 0 : 1);
  }
  return [Fragment.from(all), openStart, openEnd];
}

export const SyncedEditing = Extension.create({
  name: "syncedEditing",
  addProseMirrorPlugins: () => [
    new Plugin({
      appendTransaction: evenOut,
      props: { decorations: caretIn, transformCopied: withoutPieces },
    }),
  ],
});
