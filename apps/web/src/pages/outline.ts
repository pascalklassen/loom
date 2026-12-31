// The outline of an open Page: its headings, and the way to each. Thin lines at the Page's
// edge show it (outline-lines.tsx), and on a phone its "…" (page-menu.tsx). The text
// tells what it has, since those stand outside of it.

import { t } from "@loom/language";
import { TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { useEffect, useState } from "react";
import { create } from "zustand";
import type { MenuOfChoices } from "../shell/tree-menu.tsx";
import { headingsIn, type Heading } from "./headings.ts";
import { pageScroller } from "./page-find.tsx";

interface Outline {
  headings: readonly Heading[];
  editor: Editor;
}

/** With fewer headings there is nothing to jump between. */
const fewest = 2;
/** Between the top of what is in sight and a heading that was jumped to, in px. */
const over = 24;
/** The heading that counts is the last one above this line: one jumped to is, with some to spare. */
const reading = over + 40;

const useOutlines = create<Readonly<Record<string, Outline>>>()(() => ({}));

/** What the open Page has, null for one with hardly a heading. */
export function useOutline(pageId: string): Outline | null {
  const outline = useOutlines((all) => all[pageId]);
  return outline && outline.headings.length >= fewest ? outline : null;
}

/** The text of a Page that is open. */
export const openText = (pageId: string): Editor | undefined =>
  useOutlines.getState()[pageId]?.editor;

/** Tells the headings of this text for as long as it is open. */
export function useToldOutline(editor: Editor, pageId: string, hidden: boolean): void {
  useEffect(() => {
    if (hidden) return;
    const tell = () => {
      const headings = headingsIn(editor.state.doc);
      const before = useOutlines.getState()[pageId];
      if (before?.editor === editor && isSame(before.headings, headings)) return;
      useOutlines.setState({ [pageId]: { headings, editor } });
    };
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged) tell();
    };
    tell();
    editor.on("transaction", changed);
    return () => {
      editor.off("transaction", changed);
      const { [pageId]: own, ...others } = useOutlines.getState();
      if (own?.editor === editor) useOutlines.setState(others, true);
    };
  }, [editor, pageId, hidden]);
}

const isSame = (some: readonly Heading[], others: readonly Heading[]): boolean =>
  JSON.stringify(some) === JSON.stringify(others);

const drawn = ({ view }: Editor, { at }: Heading): HTMLElement | null => {
  const element = view.nodeDOM(at);
  return element instanceof HTMLElement ? element : null;
};

/**
 * Goes to a heading, and puts the caret there, which opens the sections around it. With a
 * finger the text isn't entered: the keyboard would come up over what was jumped to.
 */
export function goToHeading(editor: Editor, heading: Heading): void {
  const { view } = editor;
  const { tr, doc } = view.state;
  view.dispatch(tr.setSelection(TextSelection.create(doc, heading.at + 1)));
  if (!matchMedia("(pointer: coarse)").matches) view.focus();
  const element = drawn(editor, heading);
  if (!element) return;
  const scroller = pageScroller(element);
  const by = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - over;
  scroller.scrollBy({ top: by });
}

/** Which of the headings the person is reading under, -1 over the first. */
export function useHeadingInSight({ editor, headings }: Outline): number {
  const [now, setNow] = useState(-1);
  useEffect(() => {
    let frame = 0;
    const look = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const line = pageScroller(editor.view.dom).getBoundingClientRect().top + reading;
      setNow(
        headings.findLastIndex((heading) => {
          const box = drawn(editor, heading)?.getBoundingClientRect();
          // In a section that is shut it is nowhere.
          return box && box.height > 0 && box.top <= line;
        }),
      );
    };
    const soon = () => (frame ||= requestAnimationFrame(look));
    soon();
    // What scrolls the Page changes as something opens beside it.
    document.addEventListener("scroll", soon, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("scroll", soon, { capture: true });
    };
  }, [editor, headings]);
  return now;
}

/** "Outline" in a menu, which leads on to the headings. */
export const outlineItem = ({ editor, headings }: Outline): MenuOfChoices => ({
  label: t("pages.outline"),
  choices: headings.map((heading) => ({
    label: heading.words,
    depth: heading.depth,
    run: () => goToHeading(editor, heading),
  })),
});
