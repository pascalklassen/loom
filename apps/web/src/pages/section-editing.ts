// Writing in a section, in columns, in tabs, in a card and in a synced block: what Enter, Backspace and Delete do at their edges.
// In between, their blocks are written in as those of the text itself. Backspace before a
// section's title is code-editing.ts's.

import { isCard, syncedIdOf } from "@loom/pages";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import {
  Plugin,
  Selection,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { around, isBare, remove, removeColumn, unboxed } from "./blocks.ts";
import { isOpen } from "./folds.ts";

const isTitle = ({ type }: Node): boolean => type.name === "foldTitle";
/** Holds blocks that don't leave it by a key at its edge, but for an empty last line. */
const isClosed = (node: Node): boolean => syncedIdOf(node) !== null || isCard(node);
const line = ({ schema }: EditorState, words?: Node["content"]) =>
  schema.nodes["paragraph"]!.create(null, words);

/** Enter in a title goes on in the section; in one that is shut, below it. */
function leaveTitle(state: EditorState): Transaction | null {
  const { tr } = state;
  if (!isTitle(tr.selection.$from.parent) || !tr.selection.$from.sameParent(tr.selection.$to)) {
    return null;
  }
  tr.deleteSelection();
  const { $from } = tr.selection;
  const [at, words] = [$from.before(-1), $from.parent.content];
  if ($from.parentOffset === 0 && words.size > 0) return tr.insert(at, line(state));
  const rest = words.cut($from.parentOffset);
  tr.delete($from.pos, $from.end());
  const fold = tr.doc.nodeAt(at)!;
  const open = isOpen(state, at);
  const next = open ? $from.pos + 1 : at + fold.nodeSize;
  if (!open || rest.size > 0 || !isBare(fold.child(1))) tr.insert(next, line(state, rest));
  return tr.setSelection(Selection.near(tr.doc.resolve(next)));
}

/** Enter in an empty last line of a card or a synced block goes on below it. */
function leaveClosed(state: EditorState): Transaction | null {
  const { tr } = state;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth < 2 || !isClosed($from.node(-1))) return null;
  const holder = $from.node(-1);
  const isLast = $from.index(-1) === holder.childCount - 1;
  if (!isLast || holder.childCount === 1 || !isBare($from.parent)) return null;
  tr.delete($from.before(), $from.after());
  const below = $from.before() + 1;
  const next = tr.doc.resolve(below).nodeAfter;
  if (!next || !isBare(next)) tr.insert(below, line(state));
  return tr.setSelection(Selection.near(tr.doc.resolve(below)));
}

/** The words of a section's first line go up into its title, where the caret stands between them. */
function intoTitle(state: EditorState, title: number): Transaction | null {
  const { tr, doc } = state;
  const node = doc.nodeAt(title)!;
  const from = title + node.nodeSize;
  const $from = doc.resolve(from);
  const first = $from.nodeAfter;
  if (!first?.isTextblock || first.type.spec.code) return null;
  const isOnly = $from.parent.childCount === 2;
  if (isOnly) tr.replaceWith(from, from + first.nodeSize, line(state));
  else tr.delete(from, from + first.nodeSize);
  tr.insert(from - 1, first.content);
  return tr.setSelection(TextSelection.create(tr.doc, from - 1));
}

function backspace(state: EditorState): Transaction | null {
  const { tr, doc, selection } = state;
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset > 0 || $from.depth < 1) return null;
  const { nodeBefore } = doc.resolve($from.before());
  const holder = $from.node(-1);
  if (nodeBefore && isTitle(nodeBefore)) {
    return intoTitle(state, $from.before() - nodeBefore.nodeSize);
  }
  if (holder.type.name === "column" && $from.index(-1) === 0) {
    if (holder.childCount === 1 && $from.parent.content.size === 0) {
      removeColumn(tr, $from.before(-1));
    }
    // Nothing goes out of a column that has words.
    return tr;
  }
  if (holder.type.name === "tab" && $from.index(-1) === 0) {
    const tabs = $from.before(-2);
    const all = $from.node(-2);
    // Nothing goes out of a tab, and one that is empty stays: its own menu takes it away.
    if (all.children.every((tab) => tab.childCount === 1 && isBare(tab.firstChild!))) {
      remove(tr, { from: tabs, to: tabs + all.nodeSize });
    }
    return tr;
  }
  if (isClosed(holder) && $from.index(-1) === 0) {
    const isEmpty = holder.childCount === 1 && isBare($from.parent);
    if (isEmpty) unboxed(tr, $from.before(-1));
    // Nothing goes out of one that has words: out of a synced block they would be gone from the other Pages.
    return tr;
  }
  // An empty line under a section that is shut goes, and the section stays shut.
  if (nodeBefore?.type.name === "fold" && $from.parent.content.size === 0) {
    const fold = $from.before() - nodeBefore.nodeSize;
    if (isOpen(state, fold)) return null;
    tr.delete($from.before(), $from.after());
    return tr.setSelection(TextSelection.create(tr.doc, fold + nodeBefore.firstChild!.nodeSize));
  }
  return null;
}

function forwardDelete(state: EditorState): Transaction | null {
  const { $from, empty } = state.selection;
  if (!empty || !isTitle($from.parent) || $from.parentOffset < $from.parent.content.size) {
    return null;
  }
  const title = $from.before();
  // What doesn't show isn't changed.
  return isOpen(state, $from.before(-1)) ? intoTitle(state, title) : state.tr;
}

/** Marks the columns that the caret is in, for page.css: it has no other way to know. */
function caretInColumns({ doc, selection }: EditorState): DecorationSet | null {
  const at = around(doc, selection.from, "columns");
  if (at === null) return null;
  const to = at + doc.nodeAt(at)!.nodeSize;
  return DecorationSet.create(doc, [Decoration.node(at, to, { "data-caret-in": "" })]);
}

const doing =
  (change: (state: EditorState) => Transaction | null) =>
  ({ editor: { state, view } }: { editor: { state: EditorState; view: EditorView } }) => {
    const tr = change(state);
    if (!tr) return false;
    if (tr.docChanged || tr.selectionSet) view.dispatch(tr.scrollIntoView());
    return true;
  };

export const SectionEditing = Extension.create({
  name: "sectionEditing",
  // Before a list's keys, and after the lists that open at the caret.
  priority: 190,
  addProseMirrorPlugins: () => [new Plugin({ props: { decorations: caretInColumns } })],
  addKeyboardShortcuts: () => ({
    Enter: doing((state) => leaveTitle(state) ?? leaveClosed(state)),
    Backspace: doing(backspace),
    Delete: doing(forwardDelete),
  }),
});
