// The colours of code in a Page, which are the code editor's. They come from the
// shared highlighter as decorations, so the text stays plain letters.

import { onThemeChange, shownTheme } from "@loom/ui/lib/document-theme";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { HighlighterCore } from "shiki/core";
import { loadHighlighter, taughtThemes } from "../code/highlighter.ts";
import { languageOf } from "./code-languages.ts";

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
    themes: taughtThemes(highlighter, shownTheme()),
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
      const stopFollowing = onThemeChange(() => {
        const { highlighter } = key.getState(view.state)!;
        if (highlighter) view.dispatch(view.state.tr.setMeta(key, highlighter));
      });
      return {
        update: load,
        destroy: () => {
          isGone = true;
          stopFollowing();
        },
      };
    },
  });
}

export const CodeColours = Extension.create({
  name: "codeColours",
  // Before an old Version's marks, which then stand around the coloured words.
  priority: 200,
  addProseMirrorPlugins: () => [codeColours()],
});
