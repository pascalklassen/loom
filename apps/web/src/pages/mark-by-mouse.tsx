// Marks blocks with the mouse: a press in the room beside the text, dragged over it, marks
// every block it touches, as Esc and Shift with the arrows do from the keyboard. What is
// marked then moves, changes and goes together. A press that isn't dragged stays a click.

import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { useEffect, useState, type RefObject } from "react";
import { blocksOf, MarkedBlocks, unmark } from "./blocks.ts";
import { columnOf, rectAt } from "./drawn-blocks.ts";
import { scrollerOf, scrollNearEdges } from "./edge-scroll.ts";

/** How far a press may stray and still be a click. */
const click = 5;

/**
 * Keeps the browser from selecting words with this press. Told no later than here: once the
 * press is its own, it extends whatever is selected with each move, also what marking blocks
 * selected, and those are let go of again for the words. The rest of what a press beside the
 * text does stays: what had the focus and what was selected lose it.
 */
function noWords(event: Event): void {
  event.preventDefault();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  document.getSelection()?.removeAllRanges();
}

/** A part of the window. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The first and the last block that the box touches, or null. A block with others in it, such
 * as an item with items of its own, is touched where it stands by itself.
 */
function touched(view: EditorView, box: Box): { first: number; last: number } | null {
  const { doc } = view.state;
  const text = view.dom.getBoundingClientRect();
  const hits: number[] = [];
  const isOver = ({ top, bottom }: DOMRect) => top < box.bottom && bottom > box.top;
  const all = blocksOf(doc).flatMap((pos) => {
    const rect = rectAt(view, pos);
    return rect ? [{ pos, rect, end: pos + doc.nodeAt(pos)!.nodeSize }] : [];
  });
  for (const [index, { pos, rect, end }] of all.entries()) {
    if (!isOver(rect)) continue;
    const column = columnOf(doc, pos);
    const { left, right } = column === null ? text : rectAt(view, column)!;
    if (left > box.right || right < box.left) continue;
    const inside = all.slice(index + 1).filter((each) => each.pos < end);
    const ownEnds = inside[0]?.rect.top ?? rect.bottom;
    // Of a quote it may be a line under the list in it.
    const isItself = box.top < ownEnds || !inside.some((each) => isOver(each.rect));
    if (isItself) hits.push(pos);
  }
  return hits.length > 0 ? { first: hits[0]!, last: hits.at(-1)! } : null;
}

/** Marks what is between the two corners, from the one that was pressed on. */
function markIn(view: EditorView, box: Box, upwards: boolean): boolean {
  const hit = touched(view, box);
  if (!hit) return false;
  const { state } = view;
  const [first, last] = upwards ? [hit.last, hit.first] : [hit.first, hit.last];
  const marks = new MarkedBlocks(state.doc, first, last);
  if (!marks.eq(state.selection)) view.dispatch(state.tr.setSelection(marks));
  return true;
}

export function MarkByMouse({
  editor,
  frame,
}: {
  editor: Editor;
  /** What the text stands in, with the room beside it. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { view } = editor;
  /** What is drawn, as seen from the frame. */
  const [drawn, setDrawn] = useState<React.CSSProperties | null>(null);
  useEffect(() => {
    const around = frame.current!;
    const scroller = scrollerOf(around);
    if (!scroller) return;
    let letGo: (() => void) | null = null;

    const press = (down: PointerEvent) => {
      const target = down.target as HTMLElement;
      if (letGo || down.pointerType === "touch" || down.button !== 0) return;
      // Beside the text, not in it, and not on a scrollbar.
      if (!target.contains(around)) return;
      const edges = target.getBoundingClientRect();
      if (down.clientX >= edges.left + target.clientLeft + target.clientWidth) return;

      const from = around.getBoundingClientRect();
      const start = { x: down.clientX - from.left, y: down.clientY - from.top };
      const now = { x: down.clientX, y: down.clientY };
      const before = view.state;
      let isDragged = false;

      const show = () => {
        const { left, top } = around.getBoundingClientRect();
        const seen = scroller.getBoundingClientRect();
        const x = Math.min(Math.max(now.x, seen.left), seen.right);
        const y = Math.min(Math.max(now.y, seen.top), seen.bottom);
        const box = {
          left: Math.min(start.x + left, x),
          right: Math.max(start.x + left, x),
          top: Math.min(start.y + top, y),
          bottom: Math.max(start.y + top, y),
        };
        setDrawn({
          left: box.left - left,
          top: box.top - top,
          width: box.right - box.left,
          height: box.bottom - box.top,
        });
        if (!markIn(view, box, y < start.y + top)) giveBack();
      };
      /** What was selected before is selected again. */
      const giveBack = () => {
        const { state } = view;
        if (state.selection.eq(before.selection)) return;
        const { tr } = state;
        if (state.doc === before.doc) view.dispatch(tr.setSelection(before.selection));
        else if (unmark(tr)) view.dispatch(tr);
      };
      const move = ({ clientX, clientY }: PointerEvent) => {
        [now.x, now.y] = [clientX, clientY];
        if (!isDragged) {
          if (Math.hypot(clientX - down.clientX, clientY - down.clientY) < click) return;
          isDragged = true;
          scroller.setPointerCapture(down.pointerId);
          view.focus();
        }
        show();
      };
      const cancel = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || !isDragged) return;
        event.preventDefault();
        event.stopPropagation();
        giveBack();
        letGo?.();
      };
      const up = () => {
        // A click beside what is marked lets go of it.
        const { tr } = view.state;
        if (!isDragged && unmark(tr)) view.dispatch(tr);
        letGo?.();
      };
      const stopScrolling = scrollNearEdges(scroller, () => (isDragged ? now.y : null), show);
      document.addEventListener("mousedown", noWords, { once: true });
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", up);
      window.addEventListener("keydown", cancel, { capture: true });
      letGo = () => {
        letGo = null;
        stopScrolling();
        document.removeEventListener("mousedown", noWords);
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", up);
        window.removeEventListener("keydown", cancel, { capture: true });
        setDrawn(null);
      };
    };
    scroller.addEventListener("pointerdown", press);
    return () => {
      scroller.removeEventListener("pointerdown", press);
      letGo?.();
    };
  }, [view, frame]);

  return (
    drawn && (
      <div
        aria-hidden
        data-slot="marking"
        className="pointer-events-none absolute z-20 rounded-sm bg-selected"
        style={drawn}
      />
    )
  );
}
