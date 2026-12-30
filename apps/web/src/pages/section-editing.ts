// Writing in a section and in columns: what Enter, Backspace and Delete do at their edges.
// In between, their blocks are written in as those of the text itself. Backspace before a
// section's title is code-editing.ts's.

import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isBare, removeColumn } from "./blocks.ts";
import { isOpen } from "./folds.ts";

const isTitle = ({ type }: Node): boolean => type.name === "foldTitle";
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
  addKeyboardShortcuts: () => ({
    Enter: doing(leaveTitle),
    Backspace: doing(backspace),
    Delete: doing(forwardDelete),
  }),
});
