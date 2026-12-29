// The card that comes over a text once the pointer rests on a link: when it comes and
// goes, and where it is. A finger has no way to rest, so under touch there is none.

import type { Editor } from "@tiptap/react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { selectedWords } from "./link-editing.ts";
import { seenOf } from "./seen-of.ts";

/** How long the pointer rests before the card comes, and may be away before it goes. */
const restsMs = 350;
const leavesMs = 250;

/** Between the link and its card. */
const apart = 4;

export interface RestedLink {
  /** Where the link starts in the text. */
  from: number;
  to: number;
  /** The line of the link the pointer is on: a link may go over two. */
  line: number;
}

/**
 * The link the pointer rests on, of those that `links` selects; `at` finds it in the
 * text. While it is `held` for something else, Escape is that one's.
 */
export function useRestedLink(
  editor: Editor,
  links: string,
  at: (link: HTMLElement) => { from: number; to: number } | null,
  held = false,
) {
  const { view } = editor;
  const [rested, setRested] = useState<RestedLink | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const find = useRef(at);
  useEffect(() => void (find.current = at));

  useEffect(() => {
    const over = (event: PointerEvent) => {
      const link = (event.target as Element).closest<HTMLElement>(links);
      if (!link || event.pointerType === "touch" || event.buttons !== 0) return;
      const y = event.clientY;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // Selected words have the bar.
        if (!link.isConnected || selectedWords(view.state)) return;
        const found = find.current(link);
        const line = [...link.getClientRects()].findIndex(
          ({ top, bottom }) => y >= top && y <= bottom,
        );
        if (found) setRested({ from: found.from, to: found.to, line: Math.max(line, 0) });
      }, restsMs);
    };
    const out = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setRested(null), leavesMs);
    };
    // The words move on, here or from elsewhere, or are selected.
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged || selectedWords(view.state)) setRested(null);
    };
    view.dom.addEventListener("pointerover", over);
    view.dom.addEventListener("pointerout", out);
    editor.on("transaction", changed);
    return () => {
      clearTimeout(timer.current);
      view.dom.removeEventListener("pointerover", over);
      view.dom.removeEventListener("pointerout", out);
      editor.off("transaction", changed);
    };
  }, [editor, view, links]);

  const isRested = rested !== null && !held;
  useEffect(() => {
    if (!isRested) return;
    // Before the text, or an old Version, takes it: the card is what lies on top.
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      clearTimeout(timer.current);
      setRested(null);
    };
    window.addEventListener("keydown", leave, { capture: true });
    return () => window.removeEventListener("keydown", leave, { capture: true });
  }, [isRested]);

  return {
    rested,
    /** The pointer is on the card. */
    stay: () => clearTimeout(timer.current),
    leave: () => {
      timer.current = setTimeout(() => setRested(null), leavesMs);
    },
    close: () => {
      clearTimeout(timer.current);
      setRested(null);
    },
  };
}

/**
 * Where the card is: under its link, or over it where there is no room. `now` is
 * whatever else its size or its place hangs on.
 */
export function usePlaceBeside(
  { view }: Editor,
  frame: RefObject<HTMLDivElement | null>,
  card: RefObject<HTMLDivElement | null>,
  link: { at: number | undefined; line: number },
  now: unknown,
): CSSProperties | undefined {
  const [place, setPlace] = useState<CSSProperties>();
  const { at, line } = link;
  useLayoutEffect(() => {
    if (at === undefined || !frame.current || !card.current) return;
    const box = frame.current.getBoundingClientRect();
    const lines = linesAt(view, at);
    const beside = lines[line] ?? lines[0] ?? view.coordsAtPos(at);
    const { width, height } = card.current.getBoundingClientRect();
    const page = seenOf(frame.current);
    const room = height + 2 * apart;
    const over = beside.bottom + room > page.bottom && beside.top - room >= page.top;
    setPlace({
      left: Math.max(0, Math.min(beside.left - box.left, box.width - width)),
      ...(over
        ? { bottom: box.bottom - beside.top + apart }
        : { top: beside.bottom - box.top + apart }),
    });
  }, [view, frame, card, at, line, now]);
  return place;
}

/** The lines of the link at a place in the text: words with a mark, or one of Loom's own. */
function linesAt(view: Editor["view"], at: number): DOMRect[] {
  const own = view.nodeDOM(at);
  const link =
    own instanceof Element
      ? own.querySelector("a")
      : view.domAtPos(at + 1).node.parentElement?.closest("a");
  return link ? [...link.getClientRects()] : [];
}
