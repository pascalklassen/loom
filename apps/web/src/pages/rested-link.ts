// The card that comes over a text once the pointer rests on a link: when it comes and
// goes, and where it is. A finger has no way to rest, so under touch there is none, but
// for a link that has nothing else to open (`data-has-card`): that opens its card.

import type { Editor } from "@tiptap/react";
import {
  useCallback,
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
  /** The link was pressed: its card stays when the pointer goes. */
  pressed: boolean;
}

/** A link that a press opens the card of. */
const hasCard = "[data-has-card]";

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
  /** The same, for what runs between two drawings. */
  const shown = useRef<RestedLink | null>(null);
  const find = useRef(at);
  useEffect(() => void (find.current = at));

  const put = useCallback((next: RestedLink | null) => {
    clearTimeout(timer.current);
    shown.current = next;
    setRested(next);
  }, []);
  /** The pointer is away; what was pressed stays. */
  const goSoon = useCallback(() => {
    clearTimeout(timer.current);
    if (!shown.current?.pressed) timer.current = setTimeout(() => put(null), leavesMs);
  }, [put]);

  useEffect(() => {
    const lineAt = (link: HTMLElement, y: number) =>
      Math.max(
        [...link.getClientRects()].findIndex(({ top, bottom }) => y >= top && y <= bottom),
        0,
      );
    const over = (event: PointerEvent) => {
      const link = (event.target as Element).closest<HTMLElement>(links);
      if (!link || event.pointerType === "touch" || event.buttons !== 0) return;
      if (shown.current?.pressed) return;
      const y = event.clientY;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // Selected words have the bar.
        if (!link.isConnected || selectedWords(view.state)) return;
        const found = find.current(link);
        if (found) put({ ...found, line: lineAt(link, y), pressed: false });
      }, restsMs);
    };
    const pressable = ({ target }: Event) => {
      const link = (target as Element).closest<HTMLElement>(links);
      return link?.matches(hasCard) ? link : null;
    };
    /** The caret stays where it is, and a phone's keyboard down. */
    const hold = (event: Event) => {
      if (pressable(event)) event.preventDefault();
    };
    const press = (event: MouseEvent) => {
      const link = pressable(event);
      const found = link && find.current(link);
      if (!found) return;
      event.preventDefault();
      const isSame = shown.current?.pressed && shown.current.from === found.from;
      // The same again puts it away.
      put(isSame ? null : { ...found, line: lineAt(link, event.clientY), pressed: true });
    };
    const elsewhere = ({ target }: PointerEvent) => {
      const isIn = (target as Element).closest(`${hasCard}, [data-link-card]`);
      if (shown.current?.pressed && !isIn) put(null);
    };
    // The words move on, here or from elsewhere, or are selected.
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (transaction.docChanged || selectedWords(view.state)) put(null);
    };
    view.dom.addEventListener("pointerover", over);
    view.dom.addEventListener("pointerout", goSoon);
    // Before the editor takes it for a click in the text.
    view.dom.addEventListener("mousedown", hold, { capture: true });
    view.dom.addEventListener("click", press);
    document.addEventListener("pointerdown", elsewhere);
    editor.on("transaction", changed);
    return () => {
      clearTimeout(timer.current);
      view.dom.removeEventListener("pointerover", over);
      view.dom.removeEventListener("pointerout", goSoon);
      view.dom.removeEventListener("mousedown", hold, { capture: true });
      view.dom.removeEventListener("click", press);
      document.removeEventListener("pointerdown", elsewhere);
      editor.off("transaction", changed);
    };
  }, [editor, view, links, put, goSoon]);

  const isRested = rested !== null && !held;
  useEffect(() => {
    if (!isRested) return;
    // Before the text, or an old Version, takes it: the card is what lies on top.
    const leave = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      put(null);
    };
    window.addEventListener("keydown", leave, { capture: true });
    return () => window.removeEventListener("keydown", leave, { capture: true });
  }, [isRested, put]);

  return {
    rested,
    /** The pointer is on the card. */
    stay: () => clearTimeout(timer.current),
    leave: goSoon,
    close: () => put(null),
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
