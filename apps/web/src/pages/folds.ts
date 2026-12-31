// Which sections of the text are open. They start shut, but for those that were left open
// on this device (open-sections.ts). Wherever the caret goes, or a match that is found, the
// section around it opens: nobody writes where nothing shows.

import { Extension } from "@tiptap/core";
import type { Node, ResolvedPos } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Selection,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { useOpenSections } from "./open-sections.ts";

/** Where the sections start that are open. */
type Open = ReadonlySet<number>;

const key = new PluginKey<Open>("folds");

const isFold = (node: Node | null): boolean => node?.type.name === "fold";

/** Whether what is in the section at `at` shows. */
export const isOpen = (state: EditorState, at: number): boolean =>
  key.getState(state)?.has(at) ?? true;

/** Each section with where it starts. */
function foldsIn(doc: Node): { fold: Node; at: number }[] {
  const found: { fold: Node; at: number }[] = [];
  doc.descendants((node, at) => {
    if (isFold(node)) found.push({ fold: node, at });
    return !node.isTextblock;
  });
  return found;
}

/** Those the selection is in: its blocks, not its title alone. */
const around = ({ $from, $to }: Selection) => [$from, $to].flatMap(aroundPlace);

const aroundPlace = ($pos: ResolvedPos): { at: number; inTitle: boolean }[] =>
  Array.from({ length: $pos.depth }, (_, index) => index + 1)
    .filter((depth) => isFold($pos.node(depth)))
    .map((depth) => ({ at: $pos.before(depth), inTitle: $pos.index(depth) === 0 }));

/** Whether what stands at `at` is out of sight, in a section that is shut or in one around that. */
export const isShutAway = (state: EditorState, at: number): boolean =>
  aroundPlace(state.doc.resolve(at)).some((each) => !each.inTitle && !isOpen(state, each.at));

/** Opens the section at `at`, or shuts it. The caret in it goes to the end of its title then. */
export function fold(view: EditorView, at: number, open: boolean): void {
  const { tr, doc, selection } = view.state;
  if (!open) {
    const isIn = around(selection).some((each) => each.at === at && !each.inTitle);
    const title = at + 1 + doc.nodeAt(at)!.firstChild!.nodeSize - 1;
    if (isIn) tr.setSelection(TextSelection.create(tr.doc, title));
  }
  view.dispatch(tr.setMeta(key, { at, open }).setMeta("addToHistory", false));
}

function next(tr: Transaction, before: Open): Open {
  const { doc } = tr;
  const open = new Set<number>();
  let gone: Set<Node> | null = null;
  for (const at of before) {
    const { pos, deletedAfter } = tr.mapping.mapResult(at);
    if (!deletedAfter && isFold(doc.nodeAt(pos))) open.add(pos);
    else (gone ??= new Set()).add(tr.before.nodeAt(at)!);
  }
  // One that was moved is the same, elsewhere.
  if (gone) for (const { fold: node, at } of foldsIn(doc)) if (gone.has(node)) open.add(at);
  const told = tr.getMeta(key) as { at: number; open: boolean } | undefined;
  if (told?.open) open.add(told.at);
  else if (told) open.delete(told.at);
  for (const { at, inTitle } of around(tr.selection)) {
    // One that was just made is open, to be written in.
    if (!inTitle || (tr.docChanged && isNew(tr, at))) open.add(at);
  }
  const isSame = open.size === before.size && [...open].every((at) => before.has(at));
  return isSame ? before : open;
}

const isNew = (tr: Transaction, at: number): boolean =>
  !isFold(tr.before.nodeAt(tr.mapping.invert().map(at)));

// ---------------------------------------------------------------- on this device

/** Each section by its title, and which one with that title it is. */
function named(doc: Node): { name: string; at: number }[] {
  const times = new Map<string, number>();
  return foldsIn(doc).map(({ fold: { firstChild }, at }) => {
    const title = firstChild!.textContent.trim();
    const count = times.get(title) ?? 0;
    times.set(title, count + 1);
    return { name: `${count} ${title}`, at };
  });
}

const leftOpen = (doc: Node, pageId: string): Open => {
  const names = useOpenSections.getState().pages[pageId];
  return new Set(
    names ? named(doc).flatMap(({ name, at }) => (names.includes(name) ? [at] : [])) : [],
  );
};

function keep(pageId: string, { doc }: EditorState, open: Open): void {
  const names = open.size > 0 ? named(doc).filter(({ at }) => open.has(at)) : [];
  const now = names.map(({ name }) => name);
  const { pages, keep: write } = useOpenSections.getState();
  if (now.join("\n") !== (pages[pageId] ?? []).join("\n")) write(pageId, now);
}

/** Without a Page to keep them for, an old Version say, all of them start open. */
export const Folds = Extension.create<{ pageId: string | null }>({
  name: "folds",
  addOptions: () => ({ pageId: null }),
  addProseMirrorPlugins() {
    const { pageId } = this.options;
    return [
      new Plugin<Open>({
        key,
        state: {
          init: (_config, { doc }) =>
            pageId === null ? new Set(foldsIn(doc).map(({ at }) => at)) : leftOpen(doc, pageId),
          apply: next,
        },
        props: {
          decorations: (state) =>
            DecorationSet.create(
              state.doc,
              [...key.getState(state)!].map((at) =>
                Decoration.node(at, at + state.doc.nodeAt(at)!.nodeSize, { "data-open": "" }),
              ),
            ),
        },
        view: () => ({
          update({ state }, before) {
            const open = key.getState(state)!;
            const was = key.getState(before)!;
            if (pageId === null || (open === was && (open.size === 0 || state.doc === before.doc)))
              return;
            keep(pageId, state, open);
          },
        }),
      }),
    ];
  },
});
