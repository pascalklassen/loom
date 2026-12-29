// The caret of a message box, handed on to the box that takes its place.

import { touchSized } from "@loom/ui/lib/touch";
import { TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { useLayoutEffect } from "react";
import { useComposerStore } from "./composer-store.ts";

/**
 * The message box that just went with the caret in it, by what it wrote under, and where
 * in its words that was: places in the editor's document, which is made from them.
 */
let left: { key: string; anchor: number; head: number } | null = null;
const forget = () => {
  left = null;
};

/**
 * Keeps the caret where it is as a chat goes from one page to another under the
 * person: the box that goes and the one in its place change in one step. The box of
 * a chat that has just started may take a moment longer, and gets the caret unless
 * the person has put it elsewhere; on a touch screen that would bring the keyboard up
 * again, so there it is the same step or none. A box without a key of its own keeps it
 * for none.
 */
export function useCaretKept(ownKey: string | undefined, editor: Editor): void {
  const { showBox, hideBox } = useComposerStore.getState();
  useLayoutEffect(() => {
    if (ownKey === undefined) return;
    showBox(ownKey);
    if (left?.key === ownKey) {
      const { anchor, head } = left;
      const { view } = editor;
      view.focus();
      const { doc, tr } = view.state;
      const at = (place: number) => doc.resolve(Math.min(place, doc.content.size));
      view.dispatch(tr.setSelection(TextSelection.between(at(anchor), at(head))).scrollIntoView());
      forget();
    }
    return () => {
      const key = hideBox(ownKey);
      const hasStarted = key !== ownKey;
      if (!editor.view.hasFocus()) return;
      // An empty one may have the focus without the keyboard: it took it as it appeared.
      if (hasStarted && touchSized() && editor.isEmpty) return;
      const { anchor, head } = editor.state.selection;
      left = { key, anchor, head };
      if (!hasStarted || touchSized()) queueMicrotask(forget);
      else {
        for (const elsewhere of ["focusin", "pointerdown"]) {
          window.addEventListener(elsewhere, forget, { capture: true, once: true });
        }
      }
    };
  }, [ownKey, editor, showBox, hideBox]);
}
