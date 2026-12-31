// What is done to the tabs of a block of them: one more, another name, another place, and
// away. Each is a step of its own to take back, and leaves the caret on the words it was on.

import { t } from "@loom/language";
import { tabIn, type TabAttrs } from "@loom/pages";
import { closeHistory } from "@tiptap/pm/history";
import { Selection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { remove, reselect } from "./blocks.ts";
import { isTabShown, turnTo } from "./shown-tabs.ts";

/** Where the tab at this place among them starts, of the block of tabs at `tabs`. */
export function tabAt(view: EditorView, tabs: number, index: number): number {
  const before = view.state.doc.nodeAt(tabs)!.children.slice(0, index);
  return before.reduce((at, { nodeSize }) => at + nodeSize, tabs + 1);
}

/** One more at the end, which shows, with the caret in it. */
export function addTab(view: EditorView, tabs: number): void {
  const { tr, schema } = view.state;
  const node = tr.doc.nodeAt(tabs)!;
  const names = new Set(node.children.map((tab) => tabIn(tab)!.title));
  let nth = node.childCount + 1;
  while (names.has(t("pages.tabs.nth", { nth }))) nth += 1;
  const title = t("pages.tabs.nth", { nth });
  const end = tabs + node.nodeSize - 1;
  tr.insert(end, schema.nodes["tab"]!.create({ title }, schema.nodes["paragraph"]!.create()));
  tr.setSelection(Selection.near(tr.doc.resolve(end + 1)));
  view.dispatch(closeHistory(turnTo(tr, end)));
}

export function changeTab(view: EditorView, at: number, changed: Partial<TabAttrs>): void {
  const { tr } = view.state;
  for (const [name, value] of Object.entries(changed)) tr.setNodeAttribute(at, name, value);
  view.dispatch(closeHistory(tr));
}

/** Puts one in front of another, by their places among them, or with null last. */
export function placeTab(
  view: EditorView,
  tabs: number,
  index: number,
  before: number | null,
): void {
  const { tr, doc, selection } = view.state;
  const from = tabAt(view, tabs, index);
  const tab = doc.nodeAt(from)!;
  const to = from + tab.nodeSize;
  const goes = tabAt(view, tabs, before ?? doc.nodeAt(tabs)!.childCount);
  if (goes >= from && goes <= to) return;
  tr.insert(goes, tab).delete(tr.mapping.map(from), tr.mapping.map(to, -1));
  const start = goes < from ? goes : goes - tab.nodeSize;
  const { mapping } = tr;
  reselect(tr, selection, (pos) =>
    pos >= from && pos < to ? start + pos - from : mapping.map(pos),
  );
  view.dispatch(closeHistory(tr));
}

/** Takes one away with what is in it; the one beside it shows then. The last one takes the block along. */
export function removeTab(view: EditorView, tabs: number, index: number): void {
  const { tr, doc, selection } = view.state;
  const node = doc.nodeAt(tabs)!;
  const at = tabAt(view, tabs, index);
  const end = at + node.child(index).nodeSize;
  if (node.childCount === 1) {
    remove(tr, { from: tabs, to: tabs + node.nodeSize });
    view.dispatch(closeHistory(tr));
    return;
  }
  const wasShown = isTabShown(view.state, at);
  const beside = index > 0 ? tabAt(view, tabs, index - 1) : at;
  const isIn = selection.from > at && selection.to < end;
  tr.delete(at, end);
  if (isIn) tr.setSelection(Selection.near(tr.doc.resolve(beside + 1)));
  if (wasShown) turnTo(tr, beside);
  view.dispatch(closeHistory(tr));
}
