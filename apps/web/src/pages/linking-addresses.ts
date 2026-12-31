// An address that is typed becomes a link once it is over: at a space, `Enter` or
// `Shift+Enter`. It stays as it was typed, and Loom asks its website for nothing. The link
// is a step of its own, so that Ctrl+Z takes it away and leaves the words.

import { typedAddress, withoutEnd, type TextRange } from "@loom/pages";
import { Extension } from "@tiptap/core";
import { Plugin, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { linkWords } from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";

/** The address that ends at `at` and is no link yet. */
function addressBefore({ doc }: EditorState, at: number): (TextRange & { typed: string }) | null {
  if (at > doc.content.size) return null;
  const $at = doc.resolve(at);
  const { parent } = $at;
  if (!parent.isTextblock || parent.type.spec.code) return null;
  const before = parent.textBetween(0, $at.parentOffset, undefined, "\ufffc");
  const word = /(?:^|[\s\ufffc("'“„«[])((?:https?:\/\/|www\.)[^\s\ufffc]+)$/i.exec(before)?.[1];
  if (!word) return null;
  const typed = withoutEnd(word);
  const from = at - word.length;
  const to = from + typed.length;
  let isPlain = true;
  doc.nodesBetween(from, to, ({ marks }) => {
    isPlain &&= !marks.some(({ type }) => type.name === "link" || type.name === "code");
  });
  return isPlain && typedAddress(typed) !== null ? { from, to, typed } : null;
}

export const LinkingAddresses = Extension.create<{ around: PagesAround }>({
  name: "linkingAddresses",
  // Sees a key before whatever answers it.
  priority: 1200,
  addProseMirrorPlugins() {
    const { around } = this.options;
    /** Where a word has just ended, until the text has that. */
    let ended: number | null = null;
    const link = (view: EditorView): void => {
      if (ended === null || view.composing || view.isDestroyed) return;
      const address = addressBefore(view.state, ended);
      ended = null;
      if (address) linkWords(view, address, address.typed, around);
    };
    return [
      new Plugin({
        props: {
          handleTextInput(_view, from, _to, text) {
            const words = text.trimEnd();
            ended = words === text ? null : from + words.length;
            return false;
          },
          handleKeyDown(view, event) {
            const { selection } = view.state;
            ended = event.key === "Enter" && selection.empty ? selection.from : null;
            return false;
          },
          handleDOMEvents: {
            compositionend(view) {
              // ProseMirror takes in what was composed first.
              setTimeout(() => link(view));
              return false;
            },
          },
        },
        view: () => ({
          update(view, before) {
            if (view.state.doc !== before.doc) link(view);
          },
        }),
      }),
    ];
  },
});
