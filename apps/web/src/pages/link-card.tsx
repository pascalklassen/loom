// The card of a link to a website, once the pointer rests on it: where it leads, with
// Copy, Edit and Remove; in a text that can't be changed with Copy alone. A finger has
// no way to rest, so there a tap only opens it.

import { Button } from "@loom/ui/components/button";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { copyText } from "../shell/copy-text.ts";
import { AddressField } from "./address-field.tsx";
import {
  addressingIn,
  addressOf,
  linkAt,
  linkWords,
  selectedWords,
  setAddressing,
} from "./link-editing.ts";
import type { PagesAround } from "./linked-pages.ts";
import { seenOf } from "./seen-of.ts";

/** How long the pointer rests before the card comes, and may be away before it goes. */
const restsMs = 350;
const leavesMs = 250;

/** Between the link and its card. */
const apart = 4;

interface Shown {
  from: number;
  to: number;
  /** The line of the link the pointer is on: a link may go over two. */
  line: number;
}

export function LinkCard({
  editor,
  frame,
  around,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** Without them the link can't be changed: an old Version's. */
  around?: PagesAround;
}) {
  const { view } = editor;
  const { state, typing } = useEditorState({
    editor,
    selector: ({ editor: { state: now } }) => {
      const words = addressingIn(now);
      return { state: now, typing: words?.in === "card" ? words : null };
    },
    equalityFn: (a, b) => a.state === b?.state,
  });
  const [rested, setRested] = useState<Shown | null>(null);
  const [place, setPlace] = useState<CSSProperties>();
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const over = (event: PointerEvent) => {
      const link = (event.target as Element).closest<HTMLElement>("a[target=_blank]");
      if (!link || event.pointerType === "touch" || event.buttons !== 0) return;
      const y = event.clientY;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        // Selected words have the bar.
        if (!link.isConnected || selectedWords(view.state)) return;
        const found = linkAt(view.state, view.posAtDOM(link, 0));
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
  }, [editor, view]);

  const isRested = rested !== null && !typing;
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

  const words = typing ?? rested;
  const from = words?.from;
  const line = rested?.line ?? 0;
  useLayoutEffect(() => {
    if (from === undefined || !frame.current || !card.current) return;
    const box = frame.current.getBoundingClientRect();
    const { node } = view.domAtPos(from + 1);
    const link = node.parentElement?.closest("a");
    const lines = link ? [...link.getClientRects()] : [];
    const beside = lines[line] ?? lines[0] ?? view.coordsAtPos(from);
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
  }, [view, frame, from, line, typing, state]);

  if (!words) return null;
  const href = addressOf(state, words);
  const close = () => {
    clearTimeout(timer.current);
    setRested(null);
  };
  return (
    <div
      ref={card}
      role="group"
      aria-label="Link"
      style={place}
      className="absolute z-30 flex w-max max-w-[min(100%,28rem)] items-center gap-1 rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float"
      onPointerEnter={() => clearTimeout(timer.current)}
      onPointerLeave={() => {
        if (!typing) timer.current = setTimeout(() => setRested(null), leavesMs);
      }}
      onMouseDown={(event) => {
        // The caret stays in the text.
        if (!(event.target as Element).closest("input")) event.preventDefault();
      }}
    >
      {typing && around ? (
        <AddressField editor={editor} around={around} />
      ) : (
        <>
          <span title={href} className="min-w-0 truncate pr-1 pl-2 text-muted-foreground">
            {href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
          </span>
          <Button variant="ghost" size="sm" onClick={() => copyText(href, "Link")}>
            Copy
          </Button>
          {around && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAddressing(view, { from: words.from, to: words.to, in: "card" });
                  close();
                }}
              >
                Edit
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  linkWords(view, words, null, around);
                  close();
                }}
              >
                Remove
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}
