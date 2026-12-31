// Which tab of each block of tabs shows: its first one, until the person turns to another, which
// this device keeps (open-sections.ts). Wherever the caret goes, or a match that is found, the
// tab around it shows: nobody writes where nothing shows.
//
// Without this extension a text shows all of its tabs, one under the other: an old Version, say.

import { tabIn } from "@loom/pages";
import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { named, useShownTabs } from "./open-sections.ts";

/** Where the tabs start that show, one in each block of them. */
type Turned = ReadonlySet<number>;

const key = new PluginKey<Turned>("shown-tabs");

interface Tab {
  tab: Node;
  at: number;
  title: string;
}

/** The tabs of the block of them that starts at `at`. */
function tabsOf(doc: Node, at: number): Tab[] {
  const found: Tab[] = [];
  doc.nodeAt(at)!.forEach((tab, offset) => {
    found.push({ tab, at: at + 1 + offset, title: tabIn(tab)!.title });
  });
  return found;
}

/** The tabs of the whole text, by the block they are in. */
function blocksOfTabs(doc: Node): Tab[][] {
  const found: Tab[][] = [];
  doc.descendants((node, at) => {
    if (node.type.name === "tabs") found.push(tabsOf(doc, at));
    return !node.isTextblock;
  });
  return found;
}

const shownOf = (tabs: readonly Tab[], turned: Turned): Tab =>
  tabs.find(({ at }) => turned.has(at)) ?? tabs[0]!;

/** Whether this text shows all tabs, one under the other, and not one of each block at a time. */
export const showsAllTabs = (state: EditorState): boolean => key.getState(state) === undefined;

/** Which tab shows of the block of them at `tabs`, by its place among them; null where all of them do. */
export function shownTab(state: EditorState, tabs: number): number | null {
  const turned = key.getState(state);
  if (!turned || state.doc.nodeAt(tabs)?.type.name !== "tabs") return null;
  const all = tabsOf(state.doc, tabs);
  return all.indexOf(shownOf(all, turned));
}

/** The tabs around a place, the outermost first. */
function tabsAround(doc: Node, pos: number): number[] {
  const $pos = doc.resolve(pos);
  return Array.from({ length: $pos.depth }, (_, index) => index + 1)
    .filter((depth) => tabIn($pos.node(depth)) !== null)
    .map((depth) => $pos.before(depth));
}

/** Whether the tab at `at` shows, as far as its own block of tabs says. */
function isShown(doc: Node, turned: Turned, at: number): boolean {
  const $at = doc.resolve(at);
  return shownOf(tabsOf(doc, $at.before()), turned).at === at;
}
export const isTabShown = (state: EditorState, at: number): boolean => {
  const turned = key.getState(state);
  return !turned || isShown(state.doc, turned, at);
};

const isInSight = ({ doc }: EditorState, turned: Turned, pos: number): boolean =>
  tabsAround(doc, pos).every((at) => isShown(doc, turned, at));

/** Has the tab show that starts at `at` after this change. */
export const turnTo = (tr: Transaction, at: number): Transaction => tr.setMeta(key, at);

/** Turns to the tab at `at`. The caret in another of its block goes to the start of it. */
export function showTab(
  view: EditorView,
  at: number,
  /** Something is being dragged, and what is selected stays so. */
  { inDrag = false }: { inDrag?: boolean } = {},
): void {
  if (isTabShown(view.state, at)) return;
  const { tr, doc, selection } = view.state;
  const tabs = doc.resolve(at).before();
  const isInThem = selection.from > tabs && selection.to < tabs + doc.nodeAt(tabs)!.nodeSize;
  if (isInThem && !inDrag) tr.setSelection(Selection.near(doc.resolve(at + 1)));
  view.dispatch(turnTo(tr, at).setMeta("addToHistory", false));
}

/** Takes the caret out of a tab that doesn't show, to the one that does. */
export function caretIntoSight(view: EditorView): void {
  const { state } = view;
  const turned = key.getState(state);
  if (!turned) return;
  const { doc, tr, selection } = state;
  const hidden = tabsAround(doc, selection.head).find((at) => !isShown(doc, turned, at));
  if (hidden === undefined) return;
  const shown = shownOf(tabsOf(doc, doc.resolve(hidden).before()), turned);
  tr.setSelection(Selection.near(doc.resolve(shown.at + 1)));
  view.dispatch(tr.setMeta("addToHistory", false));
}

function next(tr: Transaction, before: Turned, old: EditorState): Turned {
  const told = tr.getMeta(key) as number | undefined;
  if (told === undefined && !tr.docChanged && !tr.selectionSet) return before;
  const { doc, selection } = tr;
  const turned = new Set<number>();
  let gone: Set<Node> | null = null;
  for (const at of before) {
    const { pos, deletedAfter } = tr.mapping.mapResult(at);
    if (!deletedAfter && tabIn(doc.nodeAt(pos))) turned.add(pos);
    else (gone ??= new Set()).add(tr.before.nodeAt(at)!);
  }
  const show = (at: number) => {
    for (const each of tabsOf(doc, doc.resolve(at).before())) turned.delete(each.at);
    turned.add(at);
  };
  // One that was moved is the same, elsewhere.
  if (gone) {
    for (const { tab, at } of blocksOfTabs(doc).flat()) if (gone.has(tab)) show(at);
  }
  if (told !== undefined) show(told);
  // The caret in what doesn't show, as the Page opens or in a drag, leaves that so until it is moved.
  const wasMoved = tr.selectionSet && !selection.eq(old.selection.map(doc, tr.mapping));
  if (wasMoved || (told === undefined && isInSight(old, before, old.selection.head))) {
    for (const at of tabsAround(doc, selection.head)) {
      if (!isShown(doc, turned, at)) show(at);
    }
  }
  // A block that is new, or lost the one that showed, shows its first.
  for (const tabs of blocksOfTabs(doc)) turned.add(shownOf(tabs, turned).at);
  const isSame = turned.size === before.size && [...turned].every((at) => before.has(at));
  return isSame ? before : turned;
}

// ---------------------------------------------------------------- on this device

const titled = (doc: Node) => named(blocksOfTabs(doc).flat());

function leftAt(doc: Node, pageId: string | null): Turned {
  const names = (pageId === null ? null : useShownTabs.getState().pages[pageId]) ?? [];
  const left = new Set(titled(doc).flatMap(({ name, at }) => (names.includes(name) ? [at] : [])));
  // Two that have come into one block since are one too many.
  return new Set(blocksOfTabs(doc).map((tabs) => shownOf(tabs, left).at));
}

function keep(pageId: string, { doc }: EditorState, turned: Turned): void {
  const blocks = blocksOfTabs(doc);
  const firsts = new Set(blocks.map(([first]) => first!.at));
  const now = named(blocks.flat())
    .filter(({ at }) => turned.has(at) && !firsts.has(at))
    .map(({ name }) => name);
  const { pages, keep: write } = useShownTabs.getState();
  if (now.join("\n") !== (pages[pageId] ?? []).join("\n")) write(pageId, now);
}

export const ShownTabs = Extension.create<{ pageId: string | null }>({
  name: "shownTabs",
  addOptions: () => ({ pageId: null }),
  addProseMirrorPlugins() {
    const { pageId } = this.options;
    return [
      new Plugin<Turned>({
        key,
        state: {
          init: (_config, { doc }) => leftAt(doc, pageId),
          apply: next,
        },
        props: {
          decorations(state) {
            const turned = key.getState(state)!;
            const shown = blocksOfTabs(state.doc).map((tabs) => shownOf(tabs, turned));
            return DecorationSet.create(
              state.doc,
              shown.map(({ at, tab }) =>
                Decoration.node(at, at + tab.nodeSize, { "data-shown": "" }),
              ),
            );
          },
        },
        view: (view) => {
          // What is about to be shown in one, by Find in Loom (find/drawn-text.ts).
          const onMatch = ({ target }: Event) => {
            if (!(target instanceof globalThis.Node)) return;
            const { doc } = view.state;
            for (const at of tabsAround(doc, view.posAtDOM(target, 0))) showTab(view, at);
          };
          view.dom.addEventListener("beforematch", onMatch);
          // The caret starts at the top of the text, which may be in a tab that doesn't show.
          queueMicrotask(() => {
            if (!view.isDestroyed) caretIntoSight(view);
          });
          return {
            update({ state }, before) {
              const turned = key.getState(state)!;
              const isSame = turned === key.getState(before);
              if (pageId === null || (isSame && (turned.size === 0 || state.doc === before.doc)))
                return;
              keep(pageId, state, turned);
            },
            destroy: () => view.dom.removeEventListener("beforematch", onMatch),
          };
        },
      }),
    ];
  },
});
