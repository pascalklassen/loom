// The list of blocks that "/" and "+" open under the caret. The caret stays in the
// text, whose keys go through it (block-editing.ts); here it is drawn, and clicked.

import { useEditorState, type Editor } from "@tiptap/react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { addingIn, addListId, addOptionId, pick, pointAt } from "./block-editing.ts";
import { kindsFor } from "./block-kinds.ts";

/** Between the caret's line and the list. */
const apart = 6;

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
  const [place, setPlace] = useState<React.CSSProperties>({});
  const from = adding?.from;
  const at = adding?.at;
  const words = adding?.words;

  useLayoutEffect(() => {
    if (from === undefined || !frame.current || !box.current) return;
    const around = frame.current.getBoundingClientRect();
    const line = editor.view.coordsAtPos(from);
    const { width, height } = box.current.getBoundingClientRect();
    const below = window.innerHeight - line.bottom - apart;
    const over = below < height && line.top > below;
    setPlace({
      left: Math.max(0, Math.min(line.left - around.left, around.width - width)),
      ...(over
        ? { bottom: around.bottom - line.top + apart }
        : { top: line.bottom - around.top + apart }),
    });
  }, [editor, frame, from, words]);

  useLayoutEffect(() => {
    box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [at, words]);

  if (!adding) return null;
  const kinds = kindsFor(adding.words);
  return (
    <div
      ref={box}
      style={place}
      className="absolute z-30 w-72 max-w-full rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float"
      // Keeps the caret, and a phone's keyboard, where they are.
      onMouseDown={(event) => event.preventDefault()}
    >
      <div
        id={addListId}
        role="listbox"
        aria-label="Add a block"
        // It can scroll. Tab never gets here: in the text it takes a kind, as Enter does.
        tabIndex={0}
        className="max-h-74 overflow-y-auto"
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
