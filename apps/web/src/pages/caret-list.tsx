// A list to pick from at the caret, such as the kinds of block for "/" or the Pages for
// "@". The caret stays in the text, whose keys go through the list; here it is drawn,
// and clicked. `CaretList` floats at the caret, `FootList` stands over a phone's bar.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import type { Editor } from "@tiptap/react";
import { X } from "lucide-react";
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { Foot } from "../shell/foot.tsx";
import { seenOf } from "./seen-of.ts";

/** Between the caret's line and the list, and at least between the list and the page's edge. */
const apart = 6;
/** The list's height at most; the rest scrolls. */
const tallest = 296;
/** With less room than this over a message box, a phone has the list under it. */
const leastRoom = 132;

export interface CaretOption {
  id: string;
  /** Its sign and its words. */
  content: ReactNode;
  /** It is listed and can't be picked. */
  disabled?: boolean;
  /** A line sets it apart from those over it. */
  separated?: boolean;
}

export interface ListToPick {
  /** The option `Enter` takes. */
  at: number;
  id: string;
  label: string;
  options: readonly CaretOption[];
  onPoint: (at: number) => void;
  onPick: (at: number) => void;
}

export function CaretList({
  editor,
  frame,
  from,
  overFrame = false,
  children,
  ...list
}: ListToPick & {
  editor: Editor;
  /** What it is placed in. */
  frame: RefObject<HTMLDivElement | null>;
  /** Where in the text what the person types for it starts. */
  from: number;
  /** It stands over all of the frame and is as wide, as on a phone, whose keyboard is under it. */
  overFrame?: boolean;
  /** What stands under the options. */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ box: CSSProperties; options: CSSProperties }>();
  const listed = list.options.map((option) => option.id).join();

  useLayoutEffect(() => {
    if (!frame.current || !box.current || !options.current) return;
    const around = frame.current.getBoundingClientRect();
    const page = seenOf(frame.current);
    const beside = overFrame ? around : editor.view.coordsAtPos(from);
    const { offsetWidth: width, offsetHeight: height } = box.current;
    /** What the box has besides its options. */
    const rest = height - options.current.offsetHeight;
    const below = page.bottom - beside.bottom - 2 * apart - rest;
    const above = beside.top - page.top - 2 * apart - rest;
    const needed = Math.min(options.current.scrollHeight, tallest);
    const over = overFrame
      ? above >= Math.min(needed, leastRoom) || above > below
      : below < needed && above > below;
    setPlace({
      box: {
        ...(overFrame
          ? { left: 0, right: 0, width: "auto" }
          : { left: Math.max(0, Math.min(beside.left - around.left, around.width - width)) }),
        ...(over
          ? { bottom: around.bottom - beside.top + apart }
          : { top: beside.bottom - around.top + apart }),
      },
      options: { maxHeight: Math.min(over ? above : below, tallest) },
    });
  }, [editor, frame, from, overFrame, listed]);

  return (
    <div
      ref={box}
      data-slot="caret-list"
      style={place?.box}
      className="absolute z-30 w-72 max-w-full rounded-xl bg-popover p-1 text-row text-popover-foreground shadow-float animate-in duration-150 fade-in-0"
      // Keeps the caret, and a phone's keyboard, where they are.
      onMouseDown={(event) => event.preventDefault()}
    >
      <Options {...list} ref={options} style={place?.options} />
      {children}
    </div>
  );
}

/** The same list on top of a phone's bar, which has no `Esc`: hence its Close. */
export function FootList({
  onClose,
  children,
  ...list
}: ListToPick & {
  onClose: () => void;
  /** What stands under the options. */
  children?: ReactNode;
}) {
  const options = useRef<HTMLDivElement>(null);
  return (
    <Foot>
      <div
        className="order-first border-t bg-popover px-1 pb-1 text-row text-popover-foreground"
        // Keeps the caret, and the keyboard, where they are.
        onMouseDown={(event) => event.preventDefault()}
      >
        <div className="flex min-h-9 items-center pl-2">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {list.label}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            tabIndex={-1}
            aria-label={t("common.close")}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <Options {...list} ref={options} style={{ maxHeight: "min(11.5rem, 40svh)" }} />
        {children}
      </div>
    </Foot>
  );
}

/** What an option says besides its name, at its end. */
export function Aside({ children }: { children: string }) {
  return (
    <span className="max-w-28 shrink-0 truncate text-2xs text-muted-foreground">{children}</span>
  );
}

function Options({
  at,
  id,
  label,
  options: shown,
  onPoint,
  onPick,
  ref,
  style,
}: ListToPick & { ref: RefObject<HTMLDivElement | null>; style: CSSProperties | undefined }) {
  const listed = shown.map((option) => option.id).join();
  useLayoutEffect(() => {
    const list = ref.current;
    const taken = list?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!list || !taken) return;
    // Not `scrollIntoView`, which would scroll the page too, before the list has its place.
    const { offsetTop, offsetHeight } = taken;
    const last = offsetTop + offsetHeight - list.clientHeight;
    list.scrollTop = Math.min(offsetTop, Math.max(last, list.scrollTop));
  }, [ref, at, listed, style]);
  return (
    <div
      ref={ref}
      style={style}
      id={id}
      role="listbox"
      aria-label={label}
      // It can scroll. Tab never gets here: in the text it takes an option, as Enter does.
      tabIndex={0}
      className="relative -mr-1 scroll-room-1 overflow-y-auto"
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
  );
}
