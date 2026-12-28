// Writing code in a Page: its keys, and its colours, which are the code editor's.
// The colours come from the shared highlighter as decorations, so the text stays
// plain letters.

import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { HighlighterCore } from "shiki/core";
import { loadHighlighter } from "../code/highlighter.ts";
import { loomThemeNames } from "../code/loom-themes.ts";
import { turnsInto } from "./block-kinds.ts";
import { held, turnInto } from "./blocks.ts";
import { languageOf } from "./code-languages.ts";

// ---------------------------------------------------------------- keys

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

/** Backspace at the very start of code, or of a callout, makes it text again. */
function backToText(state: EditorState): Transaction | null {
  const { tr, selection } = state;
  const { $from, empty } = selection;
  if (!empty || $from.parentOffset > 0) return null;
  const isStart =
    $from.parent.type.spec.code ||
    ($from.node(-1).type.name === "callout" && $from.index(-1) === 0);
  if (!isStart) return null;
  turnInto(tr, held(tr)!, turnsInto.find(({ id }) => id === "text")!.make);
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

// ---------------------------------------------------------------- colours

/** Longer code stays without, or each letter typed in it would wait for them. */
const longest = 30_000;

interface Coloured {
  highlighter: HighlighterCore | null;
  drawn: DecorationSet;
  /** The code as it was coloured, by where it starts. */
  blocks: ReadonlyMap<number, Node>;
}

const key = new PluginKey<Coloured>("code-colours");

function draw(block: Node, at: number, highlighter: HighlighterCore | null): Decoration[] {
  const language = languageOf(block.attrs["language"] as string | null);
  if (!language || block.content.size === 0 || block.content.size > longest) return [];
  if (!highlighter) {
    return [Decoration.node(at, at + block.nodeSize, { "aria-busy": "true" })];
  }
  const { tokens } = highlighter.codeToTokens(block.textContent, {
    lang: language.id,
    themes: loomThemeNames,
    defaultColor: false,
  });
  return tokens.flat().map(({ content, offset, htmlStyle }) => {
    const from = at + 1 + offset;
    const style = Object.entries(htmlStyle ?? {})
      .map(([name, value]) => `${name}:${value}`)
      .join(";");
    return Decoration.inline(from, from + content.length, { style });
  });
}

function colour(doc: Node, before: Coloured): Coloured {
  const { highlighter } = before;
  let { drawn } = before;
  const blocks = new Map<number, Node>();
  doc.descendants((node, pos) => {
    if (!node.type.spec.code) return !node.isTextblock;
    blocks.set(pos, node);
    if (before.blocks.get(pos) === node) return false;
    const end = pos + node.nodeSize;
    const old = drawn.find(pos, end).filter(({ from, to }) => from >= pos && to <= end);
    drawn = drawn.remove(old).add(doc, draw(node, pos, highlighter));
    return false;
  });
  return { highlighter, drawn, blocks };
}

function codeColours(): Plugin<Coloured> {
  return new Plugin<Coloured>({
    key,
    state: {
      init: (_config, { doc }) =>
        colour(doc, { highlighter: null, drawn: DecorationSet.empty, blocks: new Map() }),
      apply(tr, before) {
        const highlighter = tr.getMeta(key) as HighlighterCore | undefined;
        if (highlighter) {
          return colour(tr.doc, { highlighter, drawn: DecorationSet.empty, blocks: new Map() });
        }
        if (!tr.docChanged) return before;
        const blocks = new Map(
          [...before.blocks].map(([pos, node]) => [tr.mapping.map(pos), node] as const),
        );
        return colour(tr.doc, { ...before, blocks, drawn: before.drawn.map(tr.mapping, tr.doc) });
      },
    },
    props: { decorations: (state) => key.getState(state)?.drawn },
    view(view) {
      let isLoading = false;
      let isGone = false;
      /** The highlighter is large, so it waits for the first code. */
      const load = () => {
        const { highlighter, blocks } = key.getState(view.state)!;
        if (isLoading || highlighter || blocks.size === 0) return;
        isLoading = true;
        void loadHighlighter().then((loaded) => {
          if (!isGone) view.dispatch(view.state.tr.setMeta(key, loaded));
        });
      };
      load();
      return { update: load, destroy: () => void (isGone = true) };
    },
  });
}

export const CodeEditing = Extension.create({
  name: "codeEditing",
  // Before a list's Tab.
  priority: 200,
  addKeyboardShortcuts: () => ({
    Tab: doing(moveIn),
    "Shift-Tab": doing(moveOut),
    Backspace: doing(backToText),
  }),
  addProseMirrorPlugins: () => [codeColours()],
});
