// What the lines of a file say is kept with a link to them as it comes into the text, so
// that they are found again once they have moved. "Copy link" in Code gives the words
// along; for an address alone they are asked for here. A link that stands in the text
// already is never touched: its lines may say something else by now.

import type { LinesSaid, LinkedFile } from "@loom/contract";
import { arrivedRanges, linkTargetOf, wordsOfLines } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/** A link whose lines are asked for, and where it stands by now. */
interface Asked {
  at: number;
  to: LinkedFile;
}
const key = new PluginKey<readonly Asked[]>("lines-said");

/** The link at this place, if it is one to lines that nobody knows the words of. */
function unsaidAt(doc: Node, at: number): LinkedFile | null {
  const node = doc.nodeAt(at);
  const to = node && linkTargetOf(node);
  return to?.kind === "file" && to.lines && node!.attrs["words"] === null ? to : null;
}

/** Those that this change brought, unless it came from elsewhere. */
function broughtBy(tr: Transaction): Asked[] {
  if (!tr.docChanged || arrivedRanges(tr).length > 0) return [];
  const found = new Map<number, Asked>();
  tr.mapping.maps.forEach((map, index) => {
    const after = tr.mapping.slice(index + 1);
    map.forEach((_from, _to, start, end) => {
      const [from, to] = [after.map(start, 1), after.map(end, -1)];
      if (from >= to) return;
      tr.doc.nodesBetween(from, to, (_node, at) => {
        const link = at >= from ? unsaidAt(tr.doc, at) : null;
        if (link) found.set(at, { at, to: link });
      });
    });
  });
  return [...found.values()];
}

export function linesSaid(
  wordsOf: (to: LinkedFile) => Promise<LinesSaid | null>,
): Plugin<readonly Asked[]> {
  const ask = async (view: EditorView, asked: Asked) => {
    const words = await wordsOf(asked.to).catch(() => null);
    if (!words || view.isDestroyed) return;
    // Where it is by now, if it is there yet. Undo is about what the person did.
    const now = key.getState(view.state)!.find(({ to }) => to === asked.to);
    if (!now || !unsaidAt(view.state.doc, now.at)) return;
    view.dispatch(
      view.state.tr
        .setNodeAttribute(now.at, "words", typeof words === "string" ? wordsOfLines(words) : words)
        .setMeta("addToHistory", false),
    );
  };
  return new Plugin<readonly Asked[]>({
    key,
    state: {
      init: () => [],
      apply(tr, asked) {
        if (!tr.docChanged) return asked;
        const still = asked.flatMap(({ at, to }) => {
          const { pos, deleted } = tr.mapping.mapResult(at, 1);
          return !deleted && unsaidAt(tr.doc, pos) ? [{ at: pos, to }] : [];
        });
        const known = new Set(still.map(({ at }) => at));
        return [...still, ...broughtBy(tr).filter(({ at }) => !known.has(at))];
      },
    },
    view: (view) => ({
      update(_view, before) {
        const had = new Set(key.getState(before)?.map(({ to }) => to));
        for (const each of key.getState(view.state)!) if (!had.has(each.to)) void ask(view, each);
      },
    }),
  });
}
