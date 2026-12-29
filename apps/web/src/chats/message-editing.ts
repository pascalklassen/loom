// What is written in a message box: lines of words, and among them the Pages the
// person mentions. The words and Mentions are kept in the composer store; the editor
// shows them. A Mention comes into being in one way only, by picking a Page from the
// list that "@" opens (message-field.tsx): what is pasted or dropped is words.

import { Extension, Node, type Extensions, type JSONContent } from "@tiptap/core";
import { UndoRedo } from "@tiptap/extensions";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Slice, type Node as Written, type Schema } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { signTyped } from "../pages/block-editing.ts";
import type { PlacedMention } from "./context-chips.ts";
import type { MentionChoice } from "./mention-choices.ts";
import { MentionView } from "./mention-view.tsx";

/** The words, and where in them the names of Pages stand. */
export interface Words {
  text: string;
  mentions: readonly PlacedMention[];
}

// ---------------------------------------------------------------- the words and the editor

export function wordsIn(doc: Written): Words {
  let text = "";
  const mentions: PlacedMention[] = [];
  doc.forEach((line, _offset, index) => {
    if (index > 0) text += "\n";
    line.forEach((node) => {
      const from = text.length;
      if (node.type.name !== "mention") {
        text += node.text ?? "";
        return;
      }
      text += node.attrs["title"] as string;
      mentions.push({ pageId: node.attrs["id"] as string, at: { from, to: text.length } });
    });
  });
  return { text, mentions };
}

export function docOf({ text, mentions }: Words): JSONContent {
  const lines: JSONContent[][] = [[]];
  const write = (words: string) => {
    for (const [index, line] of words.split("\n").entries()) {
      if (index > 0) lines.push([]);
      if (line) lines.at(-1)!.push({ type: "text", text: line });
    }
  };
  let end = 0;
  for (const { pageId, at } of mentions) {
    write(text.slice(end, at.from));
    lines
      .at(-1)!
      .push({ type: "mention", attrs: { id: pageId, title: text.slice(at.from, at.to) } });
    end = at.to;
  }
  write(text.slice(end));
  return { type: "doc", content: lines.map((content) => ({ type: "paragraph", content })) };
}

export const sameWords = (a: Words, b: Words): boolean =>
  a.text === b.text &&
  a.mentions.length === b.mentions.length &&
  a.mentions.every(({ pageId, at }, index) => {
    const other = b.mentions[index]!;
    return pageId === other.pageId && at.from === other.at.from && at.to === other.at.to;
  });

/** Shows other words than those typed here: what is sent goes, and comes back if that failed. */
export function showWords(view: EditorView, words: Words): void {
  const { state } = view;
  const doc = state.schema.nodeFromJSON(docOf(words));
  const tr = state.tr.replaceWith(0, state.doc.content.size, doc.content);
  view.dispatch(
    tr
      .setSelection(TextSelection.atEnd(tr.doc))
      // Nobody typed it, so nothing takes it back.
      .setMeta("addToHistory", false)
      .setMeta("preventUpdate", true),
  );
}

/** Does this as a step of its own to take back, not together with what is typed around it. */
export function stepOfItsOwn(view: EditorView, tr: Transaction): void {
  view.dispatch(closeHistory(tr));
  view.dispatch(closeHistory(view.state.tr));
}

/** Words from elsewhere, line by line; whatever they looked like there. */
const plainSlice = (schema: Schema, words: string): Slice =>
  new Slice(
    Fragment.from(
      words
        .split(/\r\n?|\n/)
        .map((line) => schema.nodes["paragraph"]!.create(null, line ? schema.text(line) : null)),
    ),
    1,
    1,
  );

/** Puts pasted words in. */
export function pasteWords(view: EditorView, event: ClipboardEvent): boolean {
  const words = event.clipboardData?.getData("text/plain");
  if (words) {
    const tr = view.state.tr.replaceSelection(plainSlice(view.state.schema, words));
    stepOfItsOwn(view, tr.scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste"));
  }
  return true;
}

// ---------------------------------------------------------------- "@"

/** The list of Pages and files is open. */
export interface Mentioning {
  /** Where the "@" is, and where the caret. */
  from: number;
  to: number;
  /** What it is narrowed to. */
  words: string;
  /** The one `Enter` takes. */
  at: number;
}

const key = new PluginKey<Mentioning | null>("mentioning");

export const mentioningIn = (state: EditorState): Mentioning | null => key.getState(state) ?? null;

export const mentionListId = "mention-a-page";
export const mentionOptionId = ({ id }: MentionChoice): string => `mention-${id}`;

/** Longer than any name is likely to be: a sentence that has an "@" in it. */
const longest = 60;

function next(
  tr: Transaction,
  before: Mentioning | null,
  choices: (words: string) => readonly MentionChoice[],
): Mentioning | null {
  if (!tr.docChanged && !tr.selectionSet) return before;
  const { selection, doc } = tr;
  const { $from } = selection;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const to = $from.pos;
  if (!before) return signTyped(tr, to, "@") ? { from: to - 1, to, words: "", at: 0 } : null;
  const from = tr.mapping.map(before.from, -1);
  if (from < $from.start() || from > to) return null;
  const typed = doc.textBetween(from, to, "\n", "\ufffc");
  const words = typed.slice(1);
  if (!typed.startsWith("@") || /^\s|[\n\ufffc]/.test(words) || words.length > longest) return null;
  // The sentence goes on, and `Enter` sends it.
  if (/\s/.test(words) && choices(words).length === 0) return null;
  return { from, to, words, at: words === before.words ? before.at : 0 };
}

export function closeList(view: EditorView): void {
  if (mentioningIn(view.state)) view.dispatch(view.state.tr.setMeta(key, { now: null }));
}

/** Marks the list's entry `at` as the one `Enter` takes. */
export function pointAt(view: EditorView, at: number): void {
  const now = mentioningIn(view.state);
  if (now && now.at !== at) {
    view.dispatch(view.state.tr.setMeta(key, { now: { ...now, at } }));
  }
}

/** Takes away what was typed for the list, and puts a Page in its place, if one is given. */
export function finish(view: EditorView, page?: { id: string; title: string }): void {
  const now = mentioningIn(view.state);
  if (!now) return;
  const { tr, schema, selection } = view.state;
  if (page) {
    const goesOn = !/^\s/.test(selection.$head.nodeAfter?.text ?? "");
    tr.replaceWith(now.from, now.to, schema.nodes["mention"]!.create(page));
    if (goesOn) tr.insertText(" ", now.from + 1);
  } else tr.delete(now.from, now.to);
  stepOfItsOwn(view, tr.setMeta(key, { now: null }).scrollIntoView());
}

// ---------------------------------------------------------------- the editor's parts

/** Deletes the Page before or after the caret whole, which not every browser does by itself. */
function takeOut({ state, dispatch }: EditorView, side: -1 | 1): boolean {
  const { empty, $from } = state.selection;
  const beside = side < 0 ? $from.nodeBefore : $from.nodeAfter;
  if (!empty || beside?.type.name !== "mention") return false;
  const at = $from.pos;
  dispatch(state.tr.delete(Math.min(at, at + side), Math.max(at, at + side)).scrollIntoView());
  return true;
}

const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  // The caret goes past it as past a letter.
  selectable: false,
  addAttributes: () => ({ id: {}, title: {} }),
  // Without `parseHTML`: nothing that comes from outside is one.
  addNodeView: () => ReactNodeViewRenderer(MentionView, { as: "span" }),
  addKeyboardShortcuts() {
    const { editor } = this;
    return {
      Backspace: () => takeOut(editor.view, -1),
      Delete: () => takeOut(editor.view, 1),
    };
  },
  // Copied into a Page it is a link to that Page.
  renderHTML: ({ node }) => [
    "a",
    { "data-page": node.attrs["id"] as string },
    node.attrs["title"] as string,
  ],
});

/** `choices` is what the list offers for what follows an "@", as of that moment. */
export const messageParts = (choices: (words: string) => readonly MentionChoice[]): Extensions => [
  Node.create({ name: "doc", topNode: true, content: "paragraph+" }),
  Node.create({
    name: "paragraph",
    content: "inline*",
    parseHTML: () => [{ tag: "p" }],
    renderHTML: () => ["p", 0],
  }),
  Node.create({ name: "text", group: "inline" }),
  Mention,
  UndoRedo,
  Extension.create({
    name: "mentioning",
    addProseMirrorPlugins: () => [
      new Plugin<Mentioning | null>({
        key,
        view(view) {
          // Not through the editor, which leaves alone what a dialog around it has claimed.
          const shut = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.isComposing || !mentioningIn(view.state)) return;
            event.preventDefault();
            closeList(view);
          };
          view.dom.addEventListener("keydown", shut);
          return { destroy: () => view.dom.removeEventListener("keydown", shut) };
        },
        state: {
          init: () => null,
          apply(tr, before) {
            const told = tr.getMeta(key) as { now: Mentioning | null } | undefined;
            return told ? told.now : next(tr, before, choices);
          },
        },
        props: {
          attributes(state): Record<string, string> {
            const mentioning = mentioningIn(state);
            const offered = mentioning ? choices(mentioning.words) : [];
            const taken = offered[Math.min(mentioning?.at ?? 0, offered.length - 1)];
            return taken
              ? { "aria-controls": mentionListId, "aria-activedescendant": mentionOptionId(taken) }
              : {};
          },
          // Copied as it is sent: the lines one under the other.
          clipboardTextSerializer: ({ content }) =>
            wordsIn(content.firstChild!.type.schema.nodes["doc"]!.create(null, content)).text,
          handleDOMEvents: {
            blur(view) {
              closeList(view);
              return false;
            },
          },
        },
      }),
    ],
  }),
];
