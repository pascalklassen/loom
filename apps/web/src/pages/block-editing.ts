// Adding and changing blocks while writing: the list that "/" and "+" open, marking
// blocks and moving them from the keyboard, and which block the grip holds. What
// is drawn for it is in add-list.tsx and block-grip.tsx.

import type { DatabaseSetup, Page, View } from "@loom/contract";
import { aboutIn, linkNode, type TextRange } from "@loom/pages";
import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node, Schema } from "@tiptap/pm/model";
import {
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { cellAround } from "@tiptap/pm/tables";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { editorKeys } from "../keyboard/chords.ts";
import { kindKeys } from "../keyboard/text-keys.ts";
import { pickFiles } from "./adding-files.ts";
import {
  isListKind,
  kindsFor,
  turnsInto,
  type BlockKind,
  type LineKind,
  type OwnKind,
} from "./block-kinds.ts";
import {
  addBelow,
  blockAt,
  held,
  heldForList,
  isSolid,
  kindsIn,
  mark,
  MarkedBlocks,
  markNext,
  markTo,
  moveBy,
  put,
  remove,
  turnInto,
  unmark,
  type Held,
} from "./blocks.ts";
import { glideBlocks } from "./block-motion.ts";
import { caretIn, listHeld, signTyped, typedSince, type CaretTyping } from "./caret-typing.ts";
import { isOpen } from "./folds.ts";
import { isTabShown } from "./shown-tabs.ts";
import { putInLine, takesLink } from "./link-editing.ts";
import { openingItself } from "./opening-itself.ts";
import type { PagesAround } from "./linked-pages.ts";
import { useShownWebsites } from "./shown-websites.ts";
import { cellIn, moveLine, selectedLine } from "./table-editing.ts";
import { glideTableLine } from "./table-motion.ts";
import type { DatabasesAround, ViewChoice, ViewStep } from "./view-choices.ts";

/** The list of blocks is open. */
export interface Adding extends CaretTyping {
  /** Whether a "/" opened it; "+" leaves nothing in the text. */
  slash: boolean;
  /** Which list a View of a Database is picked from; null for the kinds of block. */
  step: ViewStep | null;
}

/** What a list has to pick: a kind of block, or what a View starts from. */
export type AddChoice = { kind: "block"; id: string; block: BlockKind } | ViewChoice;
export const blockChoices = (words: string): AddChoice[] =>
  kindsFor(words).map((block) => ({ kind: "block", id: block.id, block }));

/** The block the grip holds, for its menu or in a drag. */
export interface Gripped {
  at: number;
  /**
   * `corner` is the button on a picture or a file itself, `caption` a caption being written.
   * `where` asks which Page it goes to, and `leaving` is on its way there (sending-blocks.ts).
   */
  by: "menu" | "drag" | "corner" | "caption" | "where" | "leaving";
}

interface Editing {
  adding: Adding | null;
  gripped: Gripped | null;
  /** Where a View or a button goes once its Database is made. */
  making: readonly { id: string; at: number }[];
}

/** Where the block at `at` is after a change, or null once it is gone. */
export function follow(tr: Transaction, at: number): number | null {
  const { pos, deletedAfter } = tr.mapping.mapResult(at);
  return deletedAfter ? null : blockAt(tr.doc, pos);
}

const key = new PluginKey<Editing>("block-editing");

export const addingIn = (state: EditorState): Adding | null => key.getState(state)?.adding ?? null;
export const grippedIn = (state: EditorState): Gripped | null =>
  key.getState(state)?.gripped ?? null;

const set = (tr: Transaction, now: Partial<Editing>): Transaction => tr.setMeta(key, now);

/** The ids that tell a screen reader which one the caret's keys would take. */
export const addListId = "add-a-block";
export const addOptionId = ({ id }: Pick<AddChoice, "id">): string => `add-${id}`;

// ---------------------------------------------------------------- the list

function nextAdding(tr: Transaction, before: Adding | null): Adding | null {
  if (!tr.docChanged && !tr.selectionSet) return before;
  const { $from } = tr.selection;
  const caret = caretIn(tr);
  if (caret === null || $from.parent.type.spec.code) return null;
  // A cell has lines alone, and the table around it isn't what "/" would change.
  if (cellAround($from)) return null;
  if (!before) {
    return signTyped(tr, caret, "/")
      ? { from: caret - 1, to: caret, slash: true, words: "", at: 0, step: null }
      : null;
  }
  const since = typedSince(tr, before);
  if (!since) return null;
  const { from, to, typed } = since;
  if (before.slash && !typed.startsWith("/")) return null;
  const words = before.slash ? typed.slice(1) : typed;
  // A sentence, and not a name any more.
  if (/\s/.test(words) && !before.step && kindsFor(words).length === 0) return null;
  if (words.startsWith(" ")) return null;
  return { ...before, from, to, words, at: words === before.words ? before.at : 0 };
}

export const { close: closeList, pointAt } = listHeld(addingIn, (tr, adding) =>
  set(tr, { adding }),
);

const choicesIn = ({ step, words }: Adding, around: DatabasesAround): AddChoice[] | null =>
  step ? around.choices(step, words) : blockChoices(words);

/** What was typed goes, and another list is there. */
function goTo(view: EditorView, { from, to }: Adding, step: ViewStep): void {
  const { tr } = view.state;
  tr.delete(from, to);
  const adding: Adding = { from, to: from, slash: false, words: "", at: 0, step };
  view.dispatch(set(tr, { adding }).scrollIntoView());
}

/** What is around the text, which some blocks show or make. */
export interface AroundBlocks {
  pages: PagesAround;
  databases: DatabasesAround;
}

/** Takes what was picked, in place of what was typed to find it. */
export function pick(view: EditorView, choice: AddChoice, around: AroundBlocks): void {
  const adding = addingIn(view.state);
  if (!adding) return;
  switch (choice.kind) {
    case "block":
      return pickKind(view, adding, choice.block, around.pages);
    case "database":
      return adding.step?.is === "databases" && adding.step.puts === "newRow"
        ? putNode(view, adding, newRowNode(choice.id))
        : pickDatabase(view, adding, choice.id, around.databases);
    case "view":
      if (adding.step?.is === "views") putView(view, adding.step.of, choice.view);
      return;
    case "custom-block":
      return putNode(view, adding, ({ nodes }) =>
        nodes["customBlock"]!.create({ block: choice.id }),
      );
    case "website":
      // Whoever puts one in wants to see it.
      useShownWebsites.getState().show(choice.address);
      return putNode(view, adding, embedNode(choice.address));
    case "new-database":
      if (choice.withheld === null) makeDatabase(view, choice.title, around.databases);
  }
}

function pickKind(view: EditorView, adding: Adding, kind: BlockKind, pages: PagesAround): void {
  if ("leadsTo" in kind) return goTo(view, adding, kind.leadsTo);
  const { tr } = view.state;
  if ("inLine" in kind) {
    const node = kind.inLine(tr.doc.type.schema, pages.today());
    if (!node) return;
    const there = putInLine(tr, adding, openingItself(node));
    view.dispatch(set(closeHistory(there), { adding: null }));
    return;
  }
  tr.delete(adding.from, adding.to);
  if ("makes" in kind) {
    if (pages.whyNoPage() === null) void startPage(view, tr, adding.from, pages);
    return;
  }
  if (!("accept" in kind)) change(tr, (isListKind(kind) ? heldForList(tr) : held(tr))!, kind);
  view.dispatch(set(closeHistory(tr), { adding: null }).scrollIntoView());
  if ("accept" in kind) pickFiles(view, kind.accept);
}

const viewNode =
  (databaseId: string, { id: _id, position: _at, ...settings }: View) =>
  ({ nodes }: Schema) =>
    nodes["view"]!.create({ database: databaseId, ...settings });

/** A button for new rows as it is at first: it asks for the title and what Quick note does. */
const newRowNode =
  (databaseId: string) =>
  ({ nodes }: Schema) =>
    nodes["newRow"]!.create({ database: databaseId });

const embedNode =
  (address: string) =>
  ({ nodes }: Schema) =>
    nodes["embed"]!.create({ address });

/**
 * Whether these words are all of a line where the website they lead to can stand, and the
 * line then.
 */
export function lineOfLink({ doc }: EditorState, { from, to }: TextRange): Held | null {
  const $from = doc.resolve(from);
  const { parent, depth } = $from;
  if (parent.type.name !== "paragraph" || $from.start() !== from || $from.end() !== to) return null;
  const index = $from.index(depth - 1);
  const fits = $from
    .node(depth - 1)
    .canReplaceWith(index, index + 1, doc.type.schema.nodes["embed"]!);
  return fits ? { from: $from.before(), to: $from.after() } : null;
}

/** Shows the website a link leads to, in the place of its line. */
export function showWebsite(view: EditorView, line: Held, address: string): void {
  const { tr, schema } = view.state;
  useShownWebsites.getState().show(address);
  tr.delete(line.from + 1, line.to - 1);
  put(tr, held(tr, line.from)!, embedNode(address)(schema));
  view.dispatch(closeHistory(tr).scrollIntoView());
  view.focus();
}

/** A View set up as this one is now, in place of what was typed. */
function putView(view: EditorView, databaseId: string, from: View): void {
  const adding = addingIn(view.state);
  if (adding) putNode(view, adding, viewNode(databaseId, from));
}

function putNode(view: EditorView, adding: Adding, node: (schema: Schema) => Node): void {
  const { tr, schema } = view.state;
  tr.delete(adding.from, adding.to);
  put(tr, held(tr)!, node(schema));
  view.dispatch(set(closeHistory(tr), { adding: null }).scrollIntoView());
}

const onlyViewOf = (setup: DatabaseSetup | undefined): View | null =>
  setup?.views.length === 1 ? setup.views[0]! : null;

/** On to its Views, or right to the only one it has. */
function pickDatabase(view: EditorView, adding: Adding, id: string, around: DatabasesAround): void {
  const first = onlyViewOf(around.setupNow(id));
  if (first) return putView(view, id, first);
  goTo(view, adding, { is: "views", of: id });
  if (around.setupNow(id)) return;
  void around.setupOf(id).then((setup) => {
    if (view.isDestroyed) return;
    const now = addingIn(view.state);
    if (now?.step?.is !== "views" || now.step.of !== id) return;
    const one = onlyViewOf(setup);
    if (one) putView(view, id, one);
    // They are listed only now.
    else view.dispatch(set(view.state.tr, { adding: { ...now } }));
  });
}

/** Makes a Database while the person writes on, and puts its View, or its button, where it was asked for. */
function makeDatabase(view: EditorView, title: string, around: DatabasesAround): void {
  const adding = addingIn(view.state);
  if (!adding) return;
  const isButton = adding.step?.is === "databases" && adding.step.puts === "newRow";
  const { tr } = view.state;
  tr.delete(adding.from, adding.to);
  void putOnceMade(view, tr, adding.from, async () => {
    const page = await around.make(title);
    if (!page) return null;
    const setup = await around.setupOf(page.id);
    return isButton ? newRowNode(page.id) : viewNode(page.id, setup.views[0]!);
  });
}

/** Makes an empty Page inside this one, puts a link to it at `at`, and opens it at its title. */
async function startPage(
  view: EditorView,
  tr: Transaction,
  at: number,
  around: PagesAround,
): Promise<void> {
  let page: Page | null = null;
  await putOnceMade(view, tr, at, async () => {
    page = await around.makeEmpty();
    const to = page && { kind: "page" as const, id: page.id };
    return to && ((schema) => schema.nodes["paragraph"]!.create(null, linkNode(schema, to)));
  });
  if (page) around.openNew(page);
}

/** Dispatches `tr`, and puts a block at `at` once what it shows is made; null when that failed. */
async function putOnceMade(
  view: EditorView,
  tr: Transaction,
  at: number,
  make: () => Promise<((schema: Schema) => Node) | null>,
): Promise<void> {
  const id = globalThis.crypto.randomUUID();
  const { making } = key.getState(view.state)!;
  view.dispatch(set(closeHistory(tr), { adding: null, making: [...making, { id, at }] }));
  const node = await make();
  if (view.isDestroyed) return;
  const { state } = view;
  const all = key.getState(state)!.making;
  const now = all.find((each) => each.id === id)?.at;
  const done = set(state.tr, { making: all.filter((each) => each.id !== id) });
  const block = now === undefined ? null : blockAt(state.doc, now);
  if (!node || block === null) return view.dispatch(done);
  const { selection } = state;
  const isHere = blockAt(state.doc, selection.from) === block;
  put(done, held(done, block)!, node(state.schema));
  // Whoever writes elsewhere by now goes on there.
  if (!isHere) done.setSelection(selection.map(done.doc, done.mapping));
  view.dispatch(isHere ? closeHistory(done).scrollIntoView() : closeHistory(done));
}

function change(
  tr: Transaction,
  blocks: { from: number; to: number },
  kind: LineKind | OwnKind,
): void {
  if ("make" in kind) turnInto(tr, blocks, kind);
  else put(tr, blocks, kind.put(tr.doc.type.schema));
}

/** Makes a block of this kind below the one the caret is in, or in its place while that has no words. */
export function addHere(view: EditorView, kind: BlockKind, pages: PagesAround): void {
  if ("accept" in kind) {
    // Files find their own place once they are picked, and none may be.
    pickFiles(view, kind.accept);
    return;
  }
  const { tr } = view.state;
  const { from, to } = tr.selection;
  if ("inLine" in kind) {
    const node = kind.inLine(tr.doc.type.schema, pages.today());
    if (!node || !takesLink(view.state, to)) return;
    view.dispatch(closeHistory(putInLine(tr, { from: to, to }, node)).scrollIntoView());
    return;
  }
  const at = blockAt(tr.doc, Math.max(from, to - 1));
  if (at === null) return;
  if ("leadsTo" in kind) {
    addAt(view, at, kind.leadsTo);
    return;
  }
  addBelow(tr, at);
  if ("makes" in kind) return void startPage(view, tr, tr.selection.from, pages);
  change(tr, held(tr)!, kind);
  view.dispatch(closeHistory(tr).scrollIntoView());
}

/** A new line below the block at `at`, with the list open on it, or that of a `step`. */
export function addAt(view: EditorView, at: number, step: ViewStep | null = null): void {
  const { tr } = view.state;
  addBelow(tr, at);
  const { from } = tr.selection;
  const adding: Adding = { from, to: from, slash: false, words: "", at: 0, step };
  view.dispatch(set(closeHistory(tr), { adding, gripped: null }).scrollIntoView());
  view.focus();
}

function listKey(
  view: EditorView,
  adding: Adding,
  event: KeyboardEvent,
  around: AroundBlocks,
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  if (event.key === "Escape") {
    // From a Database's Views back to the Databases.
    if (adding.step?.is === "views") goTo(view, adding, { is: "databases", puts: "view" });
    else closeList(view);
    return true;
  }
  const choices = choicesIn(adding, around.databases);
  // They come in a moment, and `Enter` is meant for them.
  if (!choices) return ["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(event.key);
  if (choices.length === 0) return false;
  const at = Math.min(adding.at, choices.length - 1);
  switch (event.key) {
    case "ArrowDown":
      pointAt(view, (at + 1) % choices.length);
      return true;
    case "ArrowUp":
      pointAt(view, (at + choices.length - 1) % choices.length);
      return true;
    case "Enter":
    case "Tab":
      pick(view, choices[at]!, around);
      return true;
    default:
      return false;
  }
}

// ---------------------------------------------------------------- the grip

/** The grip takes the block at `at`, or lets go of it. */
export function grip(view: EditorView, gripped: Gripped | null): void {
  view.dispatch(set(view.state.tr, { gripped, adding: null }));
}

/** Holds blocks that go elsewhere, all of them, until they have. */
export function setAside(view: EditorView, { from, to }: Held, by: "where" | "leaving"): void {
  const { tr } = view.state;
  const last = to - tr.doc.resolve(to).nodeBefore!.nodeSize;
  if (last !== from) tr.setSelection(new MarkedBlocks(tr.doc, from, last));
  view.dispatch(set(tr, { gripped: { at: from, by }, adding: null }));
}

/** Whether what a menu was left for goes on without it. */
export const goesOn = (state: EditorState): boolean =>
  ["caption", "where", "leaving"].includes(grippedIn(state)?.by ?? "");

/** One block that was marked for its menu gives the caret back; several stay marked. */
export function giveCaretBack(tr: Transaction): void {
  const { selection } = tr;
  if (selection instanceof MarkedBlocks && isOne(selection)) unmark(tr);
}

/** The menu is shut. */
export function closeMenu(view: EditorView): void {
  const { tr } = view.state;
  giveCaretBack(tr);
  view.dispatch(goesOn(view.state) ? tr : set(tr, { gripped: null }));
}

/** Does something to the blocks the grip holds, as a step of its own to take back. */
export function act(
  view: EditorView,
  doIt: (tr: Transaction, blocks: { from: number; to: number }) => unknown,
): void {
  const { tr } = view.state;
  const blocks = held(tr, grippedIn(view.state)?.at);
  if (!blocks) return;
  doIt(tr, blocks);
  if (tr.docChanged) view.dispatch(closeHistory(tr));
}

// ---------------------------------------------------------------- keys

/** One block with text, which the person can go on writing in. */
const isOne = ({ from, to, $from }: MarkedBlocks): boolean => {
  const { nodeAfter } = $from.doc.resolve(from);
  return nodeAfter!.nodeSize === to - from && !isSolid(nodeAfter!);
};

/** Whether typing has nothing to go into: a block is held whole, such as a divider the caret stopped on. */
const isHeld = ({ selection }: EditorState): boolean =>
  selection instanceof MarkedBlocks || selection instanceof NodeSelection;

function move(view: EditorView, by: -1 | 1): void {
  const { tr } = view.state;
  const blocks = held(tr);
  if (!blocks || !moveBy(tr, blocks, by)) return;
  glideBlocks(view, () => view.dispatch(closeHistory(tr).scrollIntoView()));
}

/** With a whole row or column of a table selected, `Alt` with an arrow moves that. */
function moveSelectedLine(view: EditorView, pressed: string): boolean {
  const selected = selectedLine(view.state);
  if (!selected) return false;
  const { at, line, index } = selected;
  const [back, on] = line === "row" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  if (pressed !== back && pressed !== on) return false;
  const { tr } = view.state;
  const to = index + (pressed === on ? 1 : -1);
  if (moveLine(tr, at, line, index, to)) {
    const go = () => view.dispatch(closeHistory(tr).scrollIntoView());
    glideTableLine(view, selected, to, go);
  }
  return true;
}

/** Whether what is in the section or the tab that starts at `at` doesn't show. */
function isShut(state: EditorState, at: number): boolean {
  const { name } = state.doc.nodeAt(at)!.type;
  return (name === "fold" && !isOpen(state, at)) || (name === "tab" && !isTabShown(state, at));
}

/** Into the View, the button, the Custom block or the tabs held, whose own controls take the keys then. */
function goInto(view: EditorView): boolean {
  const { from, to } = held(view.state)!;
  const only = view.state.doc.nodeAt(from)!;
  const isTabs = only.type.name === "tabs";
  if ((aboutIn(only) === null && !isTabs) || only.nodeSize !== to - from) return false;
  const first = (view.nodeDOM(from) as HTMLElement | null)?.querySelector<HTMLElement>(
    isTabs ? "[role=tab][aria-selected=true]" : "a, button",
  );
  first?.focus();
  return Boolean(first);
}

function blockKey(view: EditorView, event: KeyboardEvent): boolean {
  const { state } = view;
  const { tr, selection } = state;
  const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
  const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
  const marked = selection instanceof MarkedBlocks ? selection : null;
  const onlyAlt = event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  if (onlyAlt && moveSelectedLine(view, event.key)) return true;
  if (by && onlyAlt) {
    move(view, by);
    return true;
  }
  if (event.key === "Escape" && plain && !event.shiftKey) {
    if (!(marked ? unmark(tr) : mark(tr))) return false;
    view.dispatch(tr);
    return true;
  }
  if (!isHeld(state) || !plain) return false;
  if (event.key === "Delete" || event.key === "Backspace") {
    remove(tr, held(tr)!);
    view.dispatch(closeHistory(tr).scrollIntoView());
    return true;
  }
  if (event.key === "Enter") {
    const { from, to } = held(tr)!;
    const only = state.doc.nodeAt(from)!;
    if (isSolid(only) && only.nodeSize === to - from) {
      // It has no text to go on in, so the next line starts below it.
      tr.insert(to, state.schema.nodes["paragraph"]!.create());
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to + 1)).scrollIntoView());
    } else grip(view, { at: from, by: "menu" });
    return true;
  }
  if (event.key === "Tab" && !event.shiftKey) return goInto(view);
  if (marked && by) {
    if (markNext(tr, by, event.shiftKey, (at) => isShut(state, at)))
      view.dispatch(tr.scrollIntoView());
    return true;
  }
  if (marked && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
    unmark(tr);
    view.dispatch(tr);
    return true;
  }
  if (event.key.length > 1 && event.key !== "Dead" && event.key !== "Process") return false;
  // Letters go on where the caret was. Several blocks, or one without text, are never written over.
  if (!marked || !isOne(marked)) return true;
  unmark(tr);
  view.dispatch(tr);
  return false;
}

// ---------------------------------------------------------------- the plugin

/** The Views, buttons and Custom blocks that selected words go across: a browser shows a selection in letters alone. */
function blocksSelected({ doc, selection }: EditorState): DecorationSet | null {
  const { from, to } = selection;
  if (from === to || selection instanceof NodeSelection) return null;
  const drawn: Decoration[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (aboutIn(node) !== null)
      drawn.push(Decoration.node(pos, pos + node.nodeSize, { "data-marked": "" }));
    return !node.isTextblock;
  });
  return drawn.length > 0 ? DecorationSet.create(doc, drawn) : null;
}

/** Draws the blocks that are marked, and the one the grip holds. */
function marks(state: EditorState): DecorationSet | null {
  const gripped = grippedIn(state);
  if (!gripped && !(state.selection instanceof MarkedBlocks)) return blocksSelected(state);
  const blocks = held(state, gripped?.at);
  if (!blocks) return null;
  const drawn: Decoration[] = [];
  state.doc.nodesBetween(blocks.from, blocks.to, (node, pos) => {
    if (pos < blocks.from) return true;
    drawn.push(Decoration.node(pos, pos + node.nodeSize, { "data-marked": "" }));
    // A table's menu is about one cell too.
    const cell = gripped?.by === "menu" ? cellIn(state, pos) : null;
    if (cell !== null) {
      const end = cell + state.doc.nodeAt(cell)!.nodeSize;
      drawn.push(Decoration.node(cell, end, { "data-marked": "" }));
    }
    return false;
  });
  return DecorationSet.create(state.doc, drawn);
}

export const BlockEditing = Extension.create<{ around: AroundBlocks }>({
  name: "blockEditing",
  // Before the keys of the kinds of block.
  priority: 1000,
  addKeyboardShortcuts: () =>
    Object.fromEntries(
      turnsInto.flatMap((kind) => {
        const { id, is } = kind;
        const keys = kindKeys[id];
        if (!keys) return [];
        const turn = ({ editor: { state, view } }: { editor: Editor }) => {
          const blocks = isListKind(kind) ? heldForList(state) : held(state);
          if (!blocks) return false;
          const now = kindsIn(state.doc, blocks).every(({ block, list }) => is(block, list));
          // Once more makes it text again.
          const { tr } = state;
          turnInto(tr, blocks, now ? turnsInto[0]! : kind);
          if (tr.docChanged) view.dispatch(closeHistory(tr));
          return true;
        };
        return [[editorKeys(keys), turn]];
      }),
    ),
  addProseMirrorPlugins() {
    const { around } = this.options;
    return [
      new Plugin<Editing>({
        key,
        state: {
          init: () => ({ adding: null, gripped: null, making: [] }),
          apply(tr, before) {
            const told = (tr.getMeta(key) ?? {}) as Partial<Editing>;
            let { gripped } = before;
            if (told.gripped !== undefined) ({ gripped } = told);
            else if (gripped && tr.docChanged) {
              const at = follow(tr, gripped.at);
              gripped = at === null ? null : { ...gripped, at };
            }
            const adding = told.adding !== undefined ? told.adding : nextAdding(tr, before.adding);
            const making = (told.making ?? before.making).map(({ id, at }) => ({
              id,
              at: tr.mapping.map(at, -1),
            }));
            return { adding, gripped, making };
          },
        },
        props: {
          decorations: marks,
          attributes(state): Record<string, string> {
            const adding = addingIn(state);
            const choices = adding && choicesIn(adding, around.databases);
            const choice = choices?.[Math.min(adding!.at, choices.length - 1)];
            return {
              ...(choice
                ? { "aria-controls": addListId, "aria-activedescendant": addOptionId(choice) }
                : {}),
              // For page.css, which shows where columns stand meanwhile.
              ...(grippedIn(state)?.by === "drag" ? { "data-dragging": "" } : {}),
            };
          },
          handleKeyDown(view, event) {
            if (event.isComposing) return false;
            const adding = addingIn(view.state);
            return (
              (adding !== null && listKey(view, adding, event, around)) || blockKey(view, event)
            );
          },
          handleTextInput: (view) => isHeld(view.state),
          handleDOMEvents: {
            // With Shift a click marks on to the block under it, once one is marked.
            mousedown(view, event) {
              const { tr, selection } = view.state;
              if (!event.shiftKey || event.button !== 0) return false;
              if (!(selection instanceof MarkedBlocks)) return false;
              const there = view.posAtCoords({ left: event.clientX, top: event.clientY });
              const block = there && blockAt(tr.doc, Math.max(there.inside, 0) || there.pos);
              if (block === null) return false;
              event.preventDefault();
              if (markTo(tr, block)) view.dispatch(tr);
              return true;
            },
            beforeinput(view, event) {
              if (!isHeld(view.state)) return false;
              event.preventDefault();
              return true;
            },
            blur(view) {
              closeList(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});
