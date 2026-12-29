// Links while writing: the list that "@" opens, where the address of a link
// to a website is typed, and what a click, a paste and the keys do to one. What is
// drawn for it is in link-list.tsx, selection-bar.tsx and link-card.tsx.

import type { LinkTarget } from "@loom/contract";
import { linkNode, loomAddressed, typedAddress, type TextRange } from "@loom/pages";
import { Extension, getMarkRange } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { ResolvedPos } from "@tiptap/pm/model";
import {
  AllSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { editorKeys, keepsChordsAttribute } from "../keyboard/chords.ts";
import { lookKeys } from "../keyboard/text-keys.ts";
import { signTyped } from "./block-editing.ts";
import { sentenceSign, targetOf, type LinkChoice, type PagesAround } from "./linked-pages.ts";

/** The list of what there is to link to is open. */
export interface Linking {
  /** Where the "@" is, and where the caret. */
  from: number;
  to: number;
  /** What it is narrowed to. */
  words: string;
  /** The one `Enter` takes; -1 while it takes none, and ends the line. */
  at: number;
  /** How many letters a button put in for it, the "@" and maybe a space before; none when it was typed. */
  put: number;
}

/** The address of these words is being typed, over them or in the card of their link. */
export interface Addressing extends TextRange {
  in: "bar" | "card";
}

interface Links {
  linking: Linking | null;
  addressing: Addressing | null;
  /** Words that become a link once the Page they name is made. */
  making: readonly (TextRange & { id: string; words: string })[];
}

const key = new PluginKey<Links>("link-editing");

export const linkingIn = (state: EditorState): Linking | null =>
  key.getState(state)?.linking ?? null;
export const addressingIn = (state: EditorState): Addressing | null =>
  key.getState(state)?.addressing ?? null;

const set = (tr: Transaction, now: Partial<Links>): Transaction => tr.setMeta(key, now);

export const linkListId = "link-to";
export const linkOptionId = ({ id }: LinkChoice): string => `link-${id}`;

// ---------------------------------------------------------------- "@"

/** Longer than any name is likely to be: a sentence that has an "@" in it. */
const longest = 60;

/**
 * Whether the words go on as a sentence, so that they name no new Page: a sign that
 * ends a part of one, or more than three words. `Enter` is the end of a line then.
 */
const isSentence = (words: string): boolean =>
  sentenceSign.test(words) || words.trim().split(/\s+/).length > 3;

/**
 * The one `Enter` takes as these words are typed: the first; or none where a sentence may
 * end with them, unless a Page has them. The arrows still go to one then.
 */
const firstAt = (words: string, choices: readonly LinkChoice[]): number =>
  sentenceSign.test(words.trimEnd().slice(-1)) && !choices.some(({ kind }) => kind === "page")
    ? -1
    : 0;

function nextLinking(tr: Transaction, before: Linking | null, around: PagesAround): Linking | null {
  if (!tr.docChanged && !tr.selectionSet) return before;
  const { selection, doc } = tr;
  const { $from } = selection;
  if (!(selection instanceof TextSelection) || !selection.empty || isCode(tr)) return null;
  const to = $from.pos;
  if (!before) {
    return signTyped(tr, to, "@") ? { from: to - 1, to, words: "", at: 0, put: 0 } : null;
  }
  const from = tr.mapping.map(before.from, -1);
  if (from < $from.start() || from > to) return null;
  const typed = doc.textBetween(from, to, "\n", "\ufffc");
  const words = typed.slice(1);
  if (!typed.startsWith("@") || /^\s|[\n\ufffc]|[.!?]\s/.test(words)) return null;
  if (words.length > longest) return null;
  if (words === before.words) return { ...before, from, to };
  const choices = around.choices(words);
  if (isSentence(words) && choices.every(({ kind }) => kind === "new")) return null;
  return { ...before, from, to, words, at: firstAt(words, choices) };
}

/** Whether the caret is in code, whose letters stay as they are. */
const isCode = ({ selection: { $from } }: Pick<EditorState, "selection">): boolean => inCode($from);

const inCode = ($pos: ResolvedPos): boolean =>
  !!$pos.parent.type.spec.code || $pos.marks().some(({ type }) => type.name === "code");

/** Whether an "@" can be put in at this place. */
export const takesLink = ({ doc }: EditorState, caret: number | null): boolean =>
  caret !== null && !inCode(doc.resolve(caret));

/** Puts an "@" in at the caret, a word on from what stands there, and opens the list. */
export function askForPage(view: EditorView): void {
  const { tr } = view.state;
  const { $head, head } = tr.selection;
  if (!(tr.selection instanceof TextSelection) || !takesLink(view.state, head)) return;
  const before = $head.nodeBefore;
  const sign = before && !(before.isText && /\s$/.test(before.text!)) ? " @" : "@";
  tr.insertText(sign, head);
  const to = head + sign.length;
  tr.setSelection(TextSelection.create(tr.doc, to));
  const linking: Linking = { from: to - 1, to, words: "", at: 0, put: sign.length };
  view.dispatch(set(closeHistory(tr), { linking }).scrollIntoView());
}

export function closeLinkList(view: EditorView): void {
  if (linkingIn(view.state)) view.dispatch(set(view.state.tr, { linking: null }));
}

/** Closes the list on the person's word. What a button put in for it goes, and what was typed stays. */
export function leaveLinkList(view: EditorView): void {
  const linking = linkingIn(view.state);
  if (!linking) return;
  const { from, words, put } = linking;
  const { tr } = view.state;
  // The space before the "@" keeps the words apart from what stands there.
  if (put > 0) tr.delete(words ? from : from + 1 - put, from + 1);
  view.dispatch(set(tr, { linking: null }));
}

/** Marks the list's entry `at` as the one `Enter` takes. */
export function pointAtLink(view: EditorView, at: number): void {
  const linking = linkingIn(view.state);
  if (linking && linking.at !== at) {
    view.dispatch(set(view.state.tr, { linking: { ...linking, at } }));
  }
}

/** Puts a link in the place of what was typed for it, with a space to go on after. */
function putLink(tr: Transaction, { from, to }: TextRange, target: LinkTarget): Transaction {
  const { $head } = tr.selection;
  const goesOn = $head.pos === to && !/^\s/.test($head.nodeAfter?.text ?? "");
  tr.replaceWith(from, to, linkNode(tr.doc.type.schema, target));
  if (goesOn) tr.insertText(" ", from + 1);
  return tr;
}

/** Links what is chosen, or a new Page, which is made while the person writes on. */
export function pickLink(view: EditorView, choice: LinkChoice, around: PagesAround): void {
  const linking = linkingIn(view.state);
  if (!linking || (choice.kind === "new" && choice.withheld !== null)) return;
  const { from, to } = linking;
  const { tr } = view.state;
  if (choice.kind !== "new") {
    const link = putLink(tr, linking, targetOf(choice));
    view.dispatch(set(closeHistory(link), { linking: null }));
    view.dispatch(view.state.tr.scrollIntoView());
    return;
  }
  const id = globalThis.crypto.randomUUID();
  const words = tr.doc.textBetween(from, to);
  const { making } = key.getState(view.state)!;
  view.dispatch(set(tr, { linking: null, making: [...making, { id, from, to, words }] }));
  void around.make(choice.title).then((page) => {
    if (view.isDestroyed) return;
    const { state } = view;
    const all = key.getState(state)!.making;
    const made = all.find((each) => each.id === id);
    const done = set(state.tr, { making: all.filter((each) => each !== made) });
    // What the person changed there meanwhile stays as it is.
    const stands = made && state.doc.textBetween(made.from, made.to) === words;
    view.dispatch(
      page && stands ? closeHistory(putLink(done, made, { kind: "page", id: page.id })) : done,
    );
  });
}

function listKey(view: EditorView, event: KeyboardEvent, around: PagesAround): boolean {
  const linking = linkingIn(view.state);
  if (!linking || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
  const choices = around.choices(linking.words);
  switch (event.key) {
    case "Escape":
      leaveLinkList(view);
      return true;
    case "ArrowDown":
      pointAtLink(view, (linking.at + 1) % choices.length);
      return true;
    case "ArrowUp":
      pointAtLink(view, (Math.max(linking.at, 0) + choices.length - 1) % choices.length);
      return true;
    case "Enter":
    case "Tab":
      if (linking.at < 0) {
        closeLinkList(view);
        return false;
      }
      pickLink(view, choices[Math.min(linking.at, choices.length - 1)]!, around);
      return true;
    default:
      return false;
  }
}

// ---------------------------------------------------------------- links to websites

/** The selected words that can have a look or a link: not a block that is held whole, nor code. */
export function selectedWords({ doc, selection }: EditorState): TextRange | null {
  const isText = selection instanceof TextSelection || selection instanceof AllSelection;
  if (!isText || selection.empty) return null;
  const { from, to } = selection;
  let has = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.spec.code) return false;
    if (node.isText) {
      has ||= node.text!.slice(Math.max(0, from - pos), to - pos).trim() !== "";
    } else if (node.isInline) has = true;
    return !has;
  });
  return has ? { from, to } : null;
}

/** All the words of the link at `pos`, and where they lead. */
export function linkAt(
  { doc, schema }: EditorState,
  pos: number,
): (TextRange & { href: string }) | null {
  const $pos = doc.resolve(pos);
  const type = schema.marks["link"]!;
  const range = getMarkRange($pos, type);
  if (!range) return null;
  const mark = type.isInSet(doc.nodeAt(range.from)!.marks)!;
  return { ...range, href: mark.attrs["href"] as string };
}

/** Where all of these words lead now; empty when they lead nowhere, or to several places. */
export function addressOf({ doc }: EditorState, { from, to }: TextRange): string {
  const found = new Set<string>();
  doc.nodesBetween(from, to, (node) => {
    const link = node.marks.find(({ type }) => type.name === "link");
    if (node.isText) found.add((link?.attrs["href"] as string | undefined) ?? "");
  });
  return found.size === 1 ? [...found][0]! : "";
}

/** Asks for the address of the selected words, or of the link the caret is in. */
export function askForAddress(view: EditorView): boolean {
  const { state } = view;
  const words = selectedWords(state);
  const link = words ? null : linkAt(state, state.selection.head);
  if (words) setAddressing(view, { ...words, in: "bar" });
  else if (link) setAddressing(view, { from: link.from, to: link.to, in: "card" });
  return words !== null || link !== null;
}

export function setAddressing(view: EditorView, addressing: Addressing | null): void {
  view.dispatch(set(view.state.tr, { addressing }));
}

/**
 * Links words to an address as the person wrote it, or takes their link away with
 * null. The address of something in Loom puts a link to that in their place, which
 * always shows its own name. False when no link may lead there.
 */
export function linkWords(
  view: EditorView,
  { from, to }: TextRange,
  typed: string | null,
  around: PagesAround,
): boolean {
  const { tr, schema } = view.state;
  const link = schema.marks["link"]!;
  const href = typed === null ? null : typedAddress(typed);
  if (typed !== null && href === null) return false;
  const target = loomAddressed(href);
  if (target !== null && around.has(target)) {
    tr.replaceWith(from, to, linkNode(schema, target));
  } else if (href === null) tr.removeMark(from, to, link);
  else {
    // The words alone: a link of Loom's own among them goes on leading there.
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      tr.addMark(Math.max(from, pos), Math.min(to, pos + node.nodeSize), link.create({ href }));
    });
  }
  view.dispatch(closeHistory(tr));
  return true;
}

/** A click on a link to a website opens it, beside Loom or in the browser. */
function openLink(view: EditorView, event: MouseEvent): boolean {
  // In a text that can't be typed in the browser follows it by itself.
  if (!view.editable || event.button !== 0 || event.shiftKey || event.altKey) return false;
  const link = (event.target as Element).closest<HTMLAnchorElement>("a[target=_blank]");
  if (!link || !view.dom.contains(link)) return false;
  window.open(link.href, "_blank", "noopener");
  return true;
}

// ---------------------------------------------------------------- the plugin

const moved = <T extends TextRange>(tr: Transaction, range: T): T | null => {
  const from = tr.mapping.map(range.from, 1);
  const to = tr.mapping.map(range.to, -1);
  return from < to ? { ...range, from, to } : null;
};

export const LinkEditing = Extension.create<{ around: PagesAround }>({
  name: "linkEditing",
  // Its list has the keys before the blocks do.
  priority: 1100,
  addKeyboardShortcuts: () => ({
    [editorKeys(lookKeys.link)]: ({ editor }) => askForAddress(editor.view),
  }),
  addProseMirrorPlugins() {
    const { around } = this.options;
    return [
      new Plugin<Links>({
        key,
        state: {
          init: () => ({ linking: null, addressing: null, making: [] }),
          apply(tr, before) {
            const told = (tr.getMeta(key) ?? {}) as Partial<Links>;
            const { addressing, making } = { ...before, ...told };
            return {
              linking:
                told.linking !== undefined ? told.linking : nextLinking(tr, before.linking, around),
              addressing: addressing && moved(tr, addressing),
              making: making.flatMap((each) => moved(tr, each) ?? []),
            };
          },
        },
        props: {
          // The browser stops showing what is selected once the address has the focus.
          decorations(state) {
            const words = addressingIn(state);
            return words
              ? DecorationSet.create(state.doc, [
                  Decoration.inline(words.from, words.to, { class: "words-held" }),
                ])
              : null;
          },
          attributes(state): Record<string, string> {
            const linking = linkingIn(state);
            const choice = linking && around.choices(linking.words)[linking.at];
            const takesKeys = selectedWords(state) ?? linkAt(state, state.selection.head);
            return {
              ...(takesKeys ? { [keepsChordsAttribute]: lookKeys.link } : {}),
              ...(choice
                ? { "aria-controls": linkListId, "aria-activedescendant": linkOptionId(choice) }
                : {}),
            };
          },
          handleKeyDown: (view, event) => !event.isComposing && listKey(view, event, around),
          handleClick: (view, _pos, event) => openLink(view, event),
          handleDOMEvents: {
            blur(view) {
              closeLinkList(view);
              return false;
            },
          },
        },
      }),
    ];
  },
});
