// A block of code in "mermaid" shows its diagram (code-view.tsx), and the code itself while
// the caret is in it. Here is when that is, and how the keys get the caret into it.

import { Extension, type Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Selection } from "@tiptap/pm/state";
import { useCallback, useEffect, useState, type RefCallback } from "react";
import { languageOf } from "./code-languages.ts";
import type { Room } from "./mermaid.ts";

export const isDiagram = ({ type, attrs }: Node): boolean =>
  type.name === "codeBlock" && languageOf(attrs["language"] as string | null)?.id === "mermaid";

/**
 * Whether the caret is in the block. What else has the focus meanwhile, such as the list of
 * languages, changes nothing; `open` shows the code to one who only looks for something in it.
 */
export function useCaretIn(
  editor: Editor,
  getPos: () => number | undefined,
): { isIn: boolean; open: () => void } {
  const [isIn, setIsIn] = useState(false);
  useEffect(() => {
    const look = () => {
      if (!editor.isFocused || !editor.isEditable) return;
      const { $anchor } = editor.state.selection;
      setIsIn($anchor.depth > 0 && $anchor.before() === getPos());
    };
    look();
    editor.on("transaction", look).on("focus", look);
    return () => void editor.off("transaction", look).off("focus", look);
  }, [editor, getPos]);
  return { isIn, open: useCallback(() => setIsIn(true), []) };
}

/** Measured in steps, so that a window that is dragged wider doesn't draw at every pixel. */
const step = 24;

/** The room of the element that `ref` goes on; null until it is laid out. */
export function useRoom(): { ref: RefCallback<HTMLElement>; room: Room | null } {
  const [room, setRoom] = useState<Room | null>(null);
  const ref = useCallback((element: HTMLElement) => {
    const measure = () => {
      const { fontFamily: font, fontSize, paddingInline } = getComputedStyle(element);
      const inside = element.clientWidth - 2 * Number.parseFloat(paddingInline);
      const width = Math.floor(inside / step) * step;
      if (width <= 0) return;
      const size = Number.parseFloat(fontSize);
      setRoom((was) =>
        was?.width === width && was.font === font && was.size === size
          ? was
          : { width, font, size },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, room };
}

/** The browser goes past code that doesn't show, so the arrows bring the caret into it. */
const into =
  (key: "up" | "down" | "left" | "right") =>
  ({ editor: { view } }: { editor: Editor }): boolean => {
    const { selection, tr } = view.state;
    const { $head, empty } = selection;
    if (!empty || !$head.parent.isTextblock || !view.endOfTextblock(key)) return false;
    const isOn = key === "down" || key === "right";
    const beside = tr.doc.resolve(isOn ? $head.after() : $head.before());
    const next = Selection.findFrom(beside, isOn ? 1 : -1);
    if (!next || !isDiagram(next.$head.parent)) return false;
    view.dispatch(tr.setSelection(next).scrollIntoView());
    return true;
  };

export const DiagramKeys = Extension.create({
  name: "diagramKeys",
  addKeyboardShortcuts: () => ({
    ArrowUp: into("up"),
    ArrowDown: into("down"),
    ArrowLeft: into("left"),
    ArrowRight: into("right"),
  }),
});
