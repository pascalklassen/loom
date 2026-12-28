// Tints the blocks a change from elsewhere touched for about two seconds, so the
// person sees what moved under their eyes. How it looks is page.css's.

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
}
const key = new PluginKey<Tint>("arrived-tint");

export function arrivedTint(): Plugin<Tint> {
  return new Plugin<Tint>({
    key,
    state: {
      init: () => ({ blocks: DecorationSet.empty, arrived: 0 }),
      apply(tr, { blocks, arrived }) {
        let next = blocks.map(tr.mapping, tr.doc);
        const over = tr.getMeta(key) as number | undefined;
        if (over !== undefined) {
          next = next.remove(next.find(undefined, undefined, (spec) => spec["arrived"] === over));
        }
        const ranges = arrivedRanges(tr);
        if (ranges.length === 0) return { blocks: next, arrived };
        const touched = blocksIn(tr.doc, ranges);
        // One that is tinted already starts again.
        next = next.remove(touched.flatMap(({ from, to }) => next.find(from + 1, to - 1)));
        const now = arrived + 1;
        return {
          arrived: now,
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
            endTint(view, arrived);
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

function endTint(view: EditorView, arrived: number): void {
  view.dispatch(view.state.tr.setMeta(key, arrived).setMeta("addToHistory", false));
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
