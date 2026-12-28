// A list to pick from at the caret, such as the kinds of block for "/" or the Pages for
// "@". The caret stays in the text, whose keys go through the list; here it is drawn,
// and clicked.

import type { Editor } from "@tiptap/react";
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

/** Between the caret's line and the list, and at least between the list and the page's edge. */
const apart = 6;
/** The list's height at most; the rest scrolls. */
const tallest = 296;

export interface CaretOption {
  id: string;
  /** Its sign and its words. */
  content: ReactNode;
  /** It is listed and can't be picked. */
  disabled?: boolean;
  /** A line sets it apart from those over it. */
  separated?: boolean;
}

export function CaretList({
  editor,
  frame,
  from,
  at,
  id,
  label,
  options: shown,
  onPoint,
  onPick,
  children,
}: {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** Where in the text what the person types for it starts. */
  from: number;
  /** The option `Enter` takes. */
  at: number;
  id: string;
  label: string;
  options: readonly CaretOption[];
  onPoint: (at: number) => void;
  onPick: (at: number) => void;
  /** What stands under the options. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ box: CSSProperties; options: CSSProperties }>();
  const listed = shown.map((option) => option.id).join();

  useLayoutEffect(() => {
    if (!frame.current || !box.current || !options.current) return;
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
  }, [editor, frame, from, listed]);

  useLayoutEffect(() => {
    const list = options.current;
    const taken = list?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!list || !taken) return;
    // Not `scrollIntoView`, which would scroll the page too, before the list has its place.
    const { offsetTop, offsetHeight } = taken;
    const last = offsetTop + offsetHeight - list.clientHeight;
    list.scrollTop = Math.min(offsetTop, Math.max(last, list.scrollTop));
  }, [at, listed, place]);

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
        id={id}
        role="listbox"
        aria-label={label}
        // It can scroll. Tab never gets here: in the text it takes an option, as Enter does.
        tabIndex={0}
        className="relative overflow-y-auto"
      >
        {shown.map(({ id: option, content, disabled, separated }, index) => (
          <Fragment key={option}>
            {separated && index > 0 && <div aria-hidden className="my-1 h-px bg-border" />}
            <div
              id={option}
              role="option"
              aria-selected={index === at}
              aria-disabled={disabled || undefined}
              className="flex min-h-row cursor-default items-center gap-2 rounded-lg px-2 aria-selected:chosen-row [&>svg]:size-4 [&>svg]:shrink-0"
              onMouseMove={() => onPoint(index)}
              onClick={() => onPick(index)}
            >
              {content}
            </div>
          </Fragment>
        ))}
      </div>
      {children}
    </div>
  );
}
