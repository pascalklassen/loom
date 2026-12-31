// Tints the blocks a change from elsewhere touched for about two seconds, so the
// person sees what moved under their eyes, and the block that a link led to in a tint of
// its own. How they look is page.css's.

import { arrivedRanges, type TextRange } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

/** With the fade in page.css this is the two seconds. */
export const tintMs = 1600;

/** The tinted blocks, and how many times anything arrived. */
interface Tint {
  blocks: DecorationSet;
  arrived: number;
  /** What arrives next the person asked for here, so it isn't tinted. */
  asked: boolean;
}
/** What a transaction says to it: which tint is over, which block to show, or whether the next arrival was asked for. */
type Said = { over: number } | { show: TextRange } | { asked: boolean };
const key = new PluginKey<Tint>("arrived-tint");

/** Says that the person has the server write in this text, or that it won't after all. */
export function askedFor(view: EditorView, asked: boolean): void {
  tell(view, { asked });
}
/** Shows the person the block they were led to. */
export function showBlock(view: EditorView, block: TextRange): void {
  tell(view, { show: block });
}
const tell = (view: EditorView, said: Said) =>
  view.dispatch(view.state.tr.setMeta(key, said).setMeta("addToHistory", false));

export function arrivedTint(): Plugin<Tint> {
  return new Plugin<Tint>({
    key,
    state: {
      init: () => ({ blocks: DecorationSet.empty, arrived: 0, asked: false }),
      apply(tr, { blocks, arrived, asked: was }) {
        let next = blocks.map(tr.mapping, tr.doc);
        const said = tr.getMeta(key) as Said | undefined;
        if (said && "over" in said) {
          const isOver = (spec: Record<string, unknown>) => spec["arrived"] === said.over;
          next = next.remove(next.find(undefined, undefined, isOver));
        }
        if (said && "show" in said) {
          const { from, to } = said.show;
          const now = arrived + 1;
          const shown = Decoration.node(from, to, { "data-led-to": "" }, { arrived: now });
          return { arrived: now, asked: was, blocks: next.add(tr.doc, [shown]) };
        }
        const asked = said && "asked" in said ? said.asked : was;
        const ranges = arrivedRanges(tr);
        if (ranges.length === 0) return { blocks: next, arrived, asked };
        if (asked) return { blocks: next, arrived, asked: false };
        const touched = blocksIn(tr.doc, ranges);
        // One that is tinted already starts again.
        next = next.remove(touched.flatMap(({ from, to }) => next.find(from + 1, to - 1)));
        const now = arrived + 1;
        return {
          arrived: now,
          asked,
          blocks: next.add(
            tr.doc,
            touched.map(({ from, to }) =>
              Decoration.node(from, to, { "data-arrived": "" }, { arrived: now }),
            ),
          ),
        };
      },
    },
    props: { decorations: (state) => key.getState(state)?.blocks },
    view(view) {
      const timers = new Set<ReturnType<typeof setTimeout>>();
      return {
        update(_view, before) {
          const arrived = key.getState(view.state)!.arrived;
          if (arrived === key.getState(before)?.arrived) return;
          const timer = setTimeout(() => {
            timers.delete(timer);
            tell(view, { over: arrived });
          }, tintMs);
          timers.add(timer);
        },
        destroy() {
          for (const timer of timers) clearTimeout(timer);
        },
      };
    },
  });
}

/** The blocks of text the ranges touch, each once. */
function blocksIn(doc: Node, ranges: readonly TextRange[]): TextRange[] {
  const found = new Map<number, TextRange>();
  const look = (from: number, to: number) => {
    let any = false;
    doc.nodesBetween(from, Math.min(to, doc.content.size), (node, at) => {
      if (!node.isTextblock) return true;
      found.set(at, { from: at, to: at + node.nodeSize });
      any = true;
      return false;
    });
    return any;
  };
  for (const { from, to } of ranges) {
    // What changed may be around the text, such as an item's checkbox: then the text in it.
    if (!look(from, to)) look(from, to + 1);
  }
  return [...found.values()];
}
