// The list of blocks that "/" and "+" open under the caret. The caret stays in the
// text, whose keys go through it (block-editing.ts); here it is drawn, and clicked.

import { useEditorState, type Editor } from "@tiptap/react";
import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { addingIn, addListId, addOptionId, pick, pointAt } from "./block-editing.ts";
import { kindsFor } from "./block-kinds.ts";

/** Between the caret's line and the list, and at least between the list and the page's edge. */
const apart = 6;
/** The list's height at most; the rest scrolls. */
const tallest = 296;

export function AddList({
  editor,
  frame,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const adding = useEditorState({ editor, selector: (now) => addingIn(now.editor.state) });
  const box = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ box: CSSProperties; options: CSSProperties }>();
  const from = adding?.from;
  const at = adding?.at;
  const words = adding?.words;

  useLayoutEffect(() => {
    if (from === undefined || !frame.current || !box.current || !options.current) return;
    const around = frame.current.getBoundingClientRect();
    // What is seen of the page: the top bar is over it.
    const page = frame.current.closest("main")!.getBoundingClientRect();
    const line = editor.view.coordsAtPos(from);
    const { width, height } = box.current.getBoundingClientRect();
    /** What the box has besides its options. */
    const rest = height - options.current.offsetHeight;
    const below = page.bottom - line.bottom - 2 * apart - rest;
    const above = line.top - page.top - 2 * apart - rest;
    const over = below < Math.min(options.current.scrollHeight, tallest) && above > below;
    setPlace({
      box: {
        left: Math.max(0, Math.min(line.left - around.left, around.width - width)),
        ...(over
          ? { bottom: around.bottom - line.top + apart }
          : { top: line.bottom - around.top + apart }),
      },
      options: { maxHeight: Math.min(over ? above : below, tallest) },
    });
  }, [editor, frame, from, words]);

  useLayoutEffect(() => {
    const list = options.current;
    const taken = list?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!list || !taken) return;
    // Not `scrollIntoView`, which would scroll the page too, before the list has its place.
    const { offsetTop, offsetHeight } = taken;
    const last = offsetTop + offsetHeight - list.clientHeight;
    list.scrollTop = Math.min(offsetTop, Math.max(last, list.scrollTop));
  }, [at, words, place]);

  if (!adding) return null;
  const kinds = kindsFor(adding.words);
  return (
    <div
      ref={box}
      style={place?.box}
      className="absolute z-30 w-72 max-w-full rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float"
      // Keeps the caret, and a phone's keyboard, where they are.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div
        ref={options}
        style={place?.options}
        id={addListId}
        role="listbox"
        aria-label="Add a block"
        // It can scroll. Tab never gets here: in the text it takes a kind, as Enter does.
        tabIndex={0}
        className="relative overflow-y-auto"
      >
        {kinds.map((kind, index) => (
          <div
            key={kind.id}
            id={addOptionId(kind)}
            role="option"
            aria-selected={index === adding.at}
            className="flex h-row cursor-default items-center gap-2 rounded-lg px-2 aria-selected:bg-chosen aria-selected:text-chosen-foreground"
            onMouseMove={() => pointAt(editor.view, index)}
            onClick={() => pick(editor.view, kind)}
          >
            <kind.sign aria-hidden className="size-4 shrink-0" />
            {kind.name}
          </div>
        ))}
      </div>
      {kinds.length === 0 && (
        <p role="status" className="px-2 py-1 text-muted-foreground">
          Nothing by that name.
        </p>
      )}
    </div>
  );
}
