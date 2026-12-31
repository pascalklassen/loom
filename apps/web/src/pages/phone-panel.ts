// The panel that takes the place of a phone's keyboard while writing (phone-bar.tsx):
// which one is open, and what it is about, marked in the text. The text has no focus
// meanwhile, and gets it back with the caret where it was.

import { t } from "@loom/language";
import { Extension } from "@tiptap/core";
import type { NodeType } from "@tiptap/pm/model";
import { liftListItem, sinkListItem } from "@tiptap/pm/schema-list";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { giveCaretBack } from "./block-editing.ts";
import { held, holdsBlocks, isBox, mark, MarkedBlocks } from "./blocks.ts";
import { selectedWords } from "./link-editing.ts";
import { cellIn } from "./table-editing.ts";

/** Blocks to add, what can be done to this block, or the kinds the selected words' block can be. */
export type Panel = "add" | "block" | "kind";

const key = new PluginKey<Panel | null>("phone-panel");

export const panelIn = (state: EditorState): Panel | null => key.getState(state) ?? null;

export function openPanel(view: EditorView, panel: Panel): void {
  const { tr } = view.state;
  if (panelIn(view.state) === "block") giveCaretBack(tr);
  if (panel === "block" && !(tr.selection instanceof MarkedBlocks)) mark(tr);
  view.dispatch(tr.setMeta(key, panel));
  showCaret(view);
}

export function closePanel(view: EditorView): void {
  const panel = panelIn(view.state);
  if (!panel) return;
  const { tr } = view.state;
  if (panel === "block") giveCaretBack(tr);
  view.dispatch(tr.setMeta(key, null));
}

/** How long a tap takes to put the caret somewhere, at most. */
const tapMs = 300;

/** The person went on elsewhere. In the text, their caret is where they tapped. */
export function leavePanel(view: EditorView): void {
  if (!view.hasFocus()) {
    closePanel(view);
    return;
  }
  const over = new AbortController();
  // Once the tap is through.
  const tapped = () => {
    over.abort();
    clearTimeout(timer);
    if (view.isDestroyed || !panelIn(view.state)) return;
    const at = browsersCaret(view);
    if (at === null) return;
    const { tr } = view.state;
    // The editor would put its own caret there again. What has no caret, such as a
    // divider, it holds by itself.
    if (!(tr.selection instanceof NodeSelection)) {
      tr.setSelection(Selection.near(tr.doc.resolve(at)));
    }
    view.dispatch(tr.setMeta(key, null));
  };
  const timer = setTimeout(tapped, tapMs);
  view.dom.addEventListener("click", tapped, { signal: over.signal });
}

/**
 * Where the browser has the caret, or null when that isn't in the text. A tap puts it
 * there, and the editor reads it a moment later.
 */
function browsersCaret(view: EditorView): number | null {
  const { focusNode, focusOffset } = document.getSelection()!;
  return view.dom.contains(focusNode) ? view.posAtDOM(focusNode!, focusOffset) : null;
}

/** Back to writing, with the keyboard. */
export function writeOn(view: EditorView): void {
  closePanel(view);
  view.focus();
  showCaret(view);
}

/** Between the caret and the edge of what is seen of the Page, at least. */
const clear = 24;

/**
 * Scrolls the Page if it has to, so that the caret shows, or the block that is held without
 * one, or the field in the text that has the focus: a picture's caption.
 */
export function showCaret(view: EditorView): void {
  const field = fieldIn(view);
  if (field) {
    show(view, field.getBoundingClientRect());
    return;
  }
  const { selection } = view.state;
  // The bar comes up with the focus, and may take its room before the editor has read
  // where the person tapped.
  const at = view.hasFocus() ? browsersCaret(view) : null;
  if (at !== null && (at < selection.from || at > selection.to)) {
    show(view, view.coordsAtPos(at));
    return;
  }
  const caret = selection instanceof MarkedBlocks ? selection.caret : selection.head;
  const block = caret === null || selection instanceof NodeSelection;
  show(
    view,
    block
      ? (view.nodeDOM(selection.from) as HTMLElement).getBoundingClientRect()
      : view.coordsAtPos(caret),
  );
}

/** The field that is typed in within the text, not in the text itself. */
export function fieldIn({ dom }: EditorView): Element | null {
  const focused = document.activeElement;
  return focused !== dom && dom.contains(focused) ? focused : null;
}

function show(view: EditorView, { top, bottom }: { top: number; bottom: number }): void {
  // Beside something the Page scrolls by itself (with-side.tsx).
  const page = view.dom.closest("[data-page-column], main")!;
  const seen = page.getBoundingClientRect();
  const over = top - clear - seen.top;
  const under = bottom + clear - seen.bottom;
  if (over < 0) page.scrollTop += over;
  else if (under > 0) page.scrollTop += Math.min(under, over);
}

// ---------------------------------------------------------------- in and out

/** Why the marked item can't go that way, or null when it can. */
export function withheldDent(state: EditorState, way: "in" | "out"): string | null {
  const { $from } = state.selection;
  const item = $from.nodeAfter!.type;
  if (way === "in") return sinkListItem(item)(state) ? null : t("pages.block.noneAbove");
  const around = $from.node(-1);
  if (holdsBlocks(around) || isBox(around)) return t("pages.block.allTheWayOut");
  // Out of a list in an item of another kind it would be no item any more.
  return $from.node($from.depth - 1).type === item ? null : t("pages.block.otherList");
}

/** Takes the marked item into the one above it, or out beside the one it is in. */
export function dent(view: EditorView, way: "in" | "out"): void {
  const go: (item: NodeType) => ReturnType<typeof sinkListItem> =
    way === "in" ? sinkListItem : liftListItem;
  const { state } = view;
  go(state.selection.$from.nodeAfter!.type)(state, (tr) => view.dispatch(closeHistory(tr)));
}

// ---------------------------------------------------------------- the plugin

/** A panel about something that is gone, or not marked any more, shuts. */
function stillAbout(panel: Panel | null, state: EditorState): Panel | null {
  if (panel === "block" && !(state.selection instanceof MarkedBlocks)) return null;
  if (panel === "kind" && !selectedWords(state)) return null;
  return panel;
}

function marks(state: EditorState): DecorationSet | null {
  const panel = panelIn(state);
  if (!panel) return null;
  const { doc, selection } = state;
  const drawn: Decoration[] = [];
  const marked = (from: number) =>
    drawn.push(Decoration.node(from, from + doc.nodeAt(from)!.nodeSize, { "data-marked": "" }));
  if (panel === "add") {
    // Without the focus the browser draws no caret.
    if (selection.$head.parent.inlineContent) {
      drawn.push(Decoration.widget(selection.head, drawnCaret, { key: "caret" }));
    }
  } else if (panel === "kind") {
    // Without the focus the browser stops showing them, at the latest once their look changes.
    drawn.push(Decoration.inline(selection.from, selection.to, { class: "words-held" }));
    const { from, to } = held(state)!;
    doc.nodesBetween(from, to, (_node, pos) => {
      if (pos < from) return true;
      marked(pos);
      return false;
    });
  } else {
    // The block is marked already; a table's panel is about one cell too.
    const cell = cellIn(state, selection.from);
    if (cell !== null) marked(cell);
  }
  return DecorationSet.create(doc, drawn);
}

function drawnCaret(): HTMLElement {
  const line = document.createElement("span");
  line.className = "caret-held";
  return line;
}

export const PhonePanel = Extension.create({
  name: "phonePanel",
  addProseMirrorPlugins: () => [
    new Plugin<Panel | null>({
      key,
      state: {
        init: () => null,
        apply(tr: Transaction, before, _old, state) {
          const told = tr.getMeta(key) as Panel | null | undefined;
          return stillAbout(told === undefined ? before : told, state);
        },
      },
      props: { decorations: marks },
    }),
  ],
});
