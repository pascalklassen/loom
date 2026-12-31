// What is typed at the caret for a list to pick from (caret-list.tsx), after "/" or "@":
// where it starts, what it is by now, and which of the list `Enter` takes. Each list keeps
// this in a plugin of its own, in a Page's text (block-editing.ts, link-editing.ts) and in
// a message box (chats/message-editing.ts).

import { arrivedRanges, saysBreak } from "@loom/pages";
import { TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** A list is open. */
export interface CaretTyping {
  /** Where what the person typed for it starts, its sign included, and where the caret is. */
  from: number;
  to: number;
  /** What it is narrowed to. */
  words: string;
  /** The one `Enter` takes. */
  at: number;
}

/** Whether this is the person's "/", or another such sign, at the caret and the start of a word. */
export function signTyped(tr: Transaction, caret: number, sign: "/" | "@"): boolean {
  if (tr.steps.length !== 1 || tr.getMeta("history$") || tr.getMeta("paste")) return false;
  if (tr.doc.content.size !== tr.before.content.size + 1 || arrivedRanges(tr).length > 0) {
    return false;
  }
  const { parent, parentOffset } = tr.doc.resolve(caret);
  const before = parent.textBetween(Math.max(0, parentOffset - 2), parentOffset, "", "\ufffc");
  return before.endsWith(sign) && /^[\s(\ufffc]?$/.test(before.slice(0, -1));
}

/** Where the person types, or null while something is selected. */
export const caretIn = ({ selection }: Transaction): number | null =>
  selection instanceof TextSelection && selection.empty ? selection.head : null;

/** What stands between the start of an open list's words and the caret now; null once that left them. */
export function typedSince(
  tr: Transaction,
  before: Pick<CaretTyping, "from">,
): { from: number; to: number; typed: string } | null {
  const { $from } = tr.selection;
  const from = tr.mapping.map(before.from, -1);
  const to = $from.pos;
  if (from < $from.start() || from > to) return null;
  const typed = tr.doc.textBetween(from, to, "\n", (leaf) => saysBreak(leaf) || "\ufffc");
  // Shift+Enter: they go on in another line.
  return typed.includes("\n") ? null : { from, to, typed };
}

/** Closing a list and marking one of its entries, for the plugin that keeps it. */
export const listHeld = <List extends CaretTyping>(
  listIn: (state: EditorState) => List | null,
  keep: (tr: Transaction, list: List | null) => Transaction,
) => ({
  close(view: EditorView): void {
    if (listIn(view.state)) view.dispatch(keep(view.state.tr, null));
  },
  /** Marks the entry `at` as the one `Enter` takes. */
  pointAt(view: EditorView, at: number): void {
    const list = listIn(view.state);
    if (list && list.at !== at) view.dispatch(keep(view.state.tr, { ...list, at }));
  },
});
