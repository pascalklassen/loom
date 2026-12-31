// Writing code in a Page: its keys. Its colours are code-colours.ts's.

import { headingLevelOf } from "@loom/pages";
import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { turnsInto } from "./block-kinds.ts";
import { held, turnInto } from "./blocks.ts";

const indent = "  ";

/** Where the lines start that the selection is in, if all of it is in one block of code. */
function lineStarts({ selection: { $from, $to } }: EditorState): number[] | null {
  const { parent } = $from;
  if (!parent.type.spec.code || !$from.sameParent($to)) return null;
  const text = parent.textContent;
  const starts: number[] = [];
  for (let at = 0; at >= 0; at = text.indexOf("\n", at) + 1 || -1) {
    const next = text.indexOf("\n", at);
    const isTouched = at <= $to.parentOffset && (next < 0 || next >= $from.parentOffset);
    if (isTouched) starts.push($from.start() + at);
  }
  return starts;
}

/** Tab: spaces at the caret, or before each line that is selected. */
function moveIn(state: EditorState): Transaction | null {
  const starts = lineStarts(state);
  if (!starts) return null;
  const { tr, selection } = state;
  if (selection.empty) return tr.insertText(indent);
  for (const start of starts.toReversed()) tr.insertText(indent, start);
  return tr;
}

/** Shift+Tab takes them away again. */
function moveOut(state: EditorState): Transaction | null {
  const starts = lineStarts(state);
  if (!starts) return null;
  const { tr, doc } = state;
  for (const start of starts.toReversed()) {
    const line = doc.textBetween(start, doc.resolve(start).end());
    const [spaces] = /^(?:\t| {0,2})/.exec(line)!;
    if (spaces) tr.delete(start, start + spaces.length);
  }
  return tr;
}

/**
 * Backspace at the very start of code, of a callout or of a section makes it text again, or
 * the heading that a section's title is.
 */
function backToText(state: EditorState): Transaction | null {
  const { tr, selection } = state;
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset > 0) return null;
  const isStart =
    $from.parent.type.spec.code ||
    $from.parent.type.name === "foldTitle" ||
    ($from.node(-1).type.name === "callout" && $from.index(-1) === 0);
  if (!isStart) return null;
  const level = headingLevelOf($from.parent);
  const kind = level === null ? "text" : `heading-${level}`;
  turnInto(
    tr,
    held(tr)!,
    turnsInto.find(({ id }) => id === kind)!,
  );
  return tr;
}

const doing =
  (change: (state: EditorState) => Transaction | null) =>
  ({ editor: { state, view } }: { editor: { state: EditorState; view: EditorView } }) => {
    const tr = change(state);
    if (!tr) return false;
    view.dispatch(tr.scrollIntoView());
    return true;
  };

export const CodeEditing = Extension.create({
  name: "codeEditing",
  // Before a list's Tab.
  priority: 200,
  addKeyboardShortcuts: () => ({
    Tab: doing(moveIn),
    "Shift-Tab": doing(moveOut),
    Backspace: doing(backToText),
  }),
});
