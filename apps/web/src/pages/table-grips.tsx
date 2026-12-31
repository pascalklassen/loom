// The grips of a plain table, at the left of the row and over the column under the pointer.
// Dragged, one moves its row or column to where the line in ink shows; clicked, it selects it.
// They are for a mouse alone: the block's menu moves both as well, and so does `Alt` with an
// arrow once a whole row or column is selected.

import { t } from "@loom/language";
import { Button } from "@loom/ui/components/button";
import { closeHistory } from "@tiptap/pm/history";
import { TableMap } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { GripVertical } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { scrollerOf, scrollNearEdges } from "./edge-scroll.ts";
import {
  canMoveLine,
  linesIn,
  lineSelected,
  moveLine,
  placeInTable,
  type Line,
} from "./table-editing.ts";

/** How far a press may stray and still be a click. */
const click = 5;

/** The cell under the pointer, by its table. */
interface Over {
  /** Where the table starts. */
  at: number;
  row: number;
  column: number;
  /** Where the grips stand, as seen from the frame. */
  beside: React.CSSProperties;
  above: React.CSSProperties;
}

/** The table's cells as they are drawn: what of them is in sight, and its rows and columns. */
function drawnTable(view: EditorView, at: number) {
  const table = view.state.doc.nodeAt(at);
  const box = view.nodeDOM(at) as HTMLElement | null;
  if (table?.type.name !== "table" || !box?.isConnected) return null;
  const map = TableMap.get(table);
  const rectOf = (row: number, column: number) => {
    const cell = map.map[row * map.width + column]!;
    return {
      starts: map.findCell(cell),
      rect: (view.nodeDOM(at + 1 + cell) as HTMLElement).getBoundingClientRect(),
    };
  };
  /** Where each row or column starts, and where the last one ends. */
  const edges = (line: Line): number[] => {
    const count = linesIn(table, line);
    const found = Array.from({ length: count }, (_, index) => {
      const others = linesIn(table, line === "row" ? "column" : "row");
      for (let other = 0; other < others; other += 1) {
        const { starts, rect } = line === "row" ? rectOf(index, other) : rectOf(other, index);
        if (line === "row" && starts.top === index) return rect.top;
        if (line === "column" && starts.left === index) return rect.left;
      }
      return Number.NaN;
    });
    const { right, bottom } = rectOf(map.height - 1, map.width - 1).rect;
    return [...found, line === "row" ? bottom : right];
  };
  return { table, seen: box.getBoundingClientRect(), edges };
}

/** A place a row or column can go to, and the line that shows it. */
interface Landing {
  to: number;
  style: React.CSSProperties;
}

/** The nearest place to the pointer that this row or column can go to, or null when that is its own. */
function landingAt(
  view: EditorView,
  frame: HTMLElement,
  { at, line, index }: Held,
  { x, y }: { x: number; y: number },
): Landing | null {
  const drawn = drawnTable(view, at);
  if (!drawn) return null;
  const { table, seen, edges } = drawn;
  const pointer = line === "row" ? y : x;
  const places = edges(line).flatMap((edge, before) => {
    const to = before > index ? before - 1 : before;
    if (to !== index && !canMoveLine(table, line, index, to)) return [];
    return [{ to, edge, away: Math.abs(edge - pointer) }];
  });
  const nearest = places.toSorted((a, b) => a.away - b.away)[0];
  if (!nearest || nearest.to === index) return null;
  const around = frame.getBoundingClientRect();
  if (line === "row") {
    const style = { top: nearest.edge - around.top - 1, left: seen.left - around.left };
    return { to: nearest.to, style: { ...style, width: seen.width, height: 2 } };
  }
  const left = Math.min(Math.max(nearest.edge, seen.left), seen.right);
  const style = { left: left - around.left - 1, top: seen.top - around.top };
  return { to: nearest.to, style: { ...style, height: seen.height, width: 2 } };
}

/** The row or column that is held, from the press on. */
interface Held {
  at: number;
  line: Line;
  index: number;
}
interface Press extends Held {
  x: number;
  y: number;
  now: { x: number; y: number };
}

export function TableGrips({
  editor,
  frame,
}: {
  editor: Editor;
  /** What they are placed in, where the pointer is followed. */
  frame: RefObject<HTMLDivElement | null>;
}) {
  const { view } = editor;
  const [over, setOver] = useState<Over | null>(null);
  const [landing, setLanding] = useState<Landing | null>(null);
  const [isDragged, setIsDragged] = useState(false);
  const press = useRef<Press | null>(null);
  const grips = useRef<HTMLDivElement>(null);

  const letGo = useCallback(() => {
    press.current = null;
    setLanding(null);
    setIsDragged(false);
  }, []);
  const show = useCallback(() => {
    const held = press.current;
    if (held) setLanding(landingAt(view, frame.current!, held, held.now));
  }, [view, frame]);

  useEffect(() => {
    const around = frame.current!;
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || press.current) return;
      const target = event.target as Element;
      if (grips.current?.contains(target)) return;
      setOver(event.buttons === 0 ? overCell(view, around, target) : null);
    };
    const away = () => {
      if (!press.current) setOver(null);
    };
    // What they stand beside may be elsewhere now.
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      setOver(null);
      letGo();
    };
    around.addEventListener("pointermove", move);
    around.addEventListener("pointerleave", away);
    around.addEventListener("scroll", away, { capture: true });
    editor.on("transaction", changed);
    return () => {
      around.removeEventListener("pointermove", move);
      around.removeEventListener("pointerleave", away);
      around.removeEventListener("scroll", away, { capture: true });
      editor.off("transaction", changed);
    };
  }, [editor, view, frame, letGo]);

  useEffect(() => {
    if (!isDragged) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      letGo();
    };
    window.addEventListener("keydown", cancel, { capture: true });
    const stop = scrollNearEdges(
      scrollerOf(frame.current!),
      () => (press.current?.line === "row" ? press.current.now.y : null),
      show,
    );
    return () => {
      window.removeEventListener("keydown", cancel, { capture: true });
      stop();
    };
  }, [isDragged, frame, letGo, show]);

  if (!over) return null;
  const select = ({ at, line, index }: Held) => {
    // First, as the browser would put a selection of its own over that of the cells.
    view.focus();
    view.dispatch(view.state.tr.setSelection(lineSelected(view.state.doc, at, line, index)));
  };
  const grip = (line: Line, style: React.CSSProperties) => (
    <Button
      variant="table-grip"
      size="table-grip"
      tabIndex={-1}
      data-line={line}
      className="absolute z-10 -translate-1/2 cursor-grab touch-none data-[line=column]:rotate-90 active:cursor-grabbing"
      style={style}
      aria-label={t(`pages.block.${line}Grip`)}
      title={t(`pages.block.${line}Grip`)}
      // The focus stays in the text.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        event.preventDefault();
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const { clientX: x, clientY: y } = event;
        press.current = { at: over.at, line, index: over[line], x, y, now: { x, y } };
      }}
      onPointerMove={({ clientX: x, clientY: y }) => {
        const held = press.current;
        if (!held) return;
        held.now = { x, y };
        if (!isDragged) {
          if (Math.hypot(x - held.x, y - held.y) < click) return;
          select(held);
          setIsDragged(true);
        }
        show();
      }}
      onPointerUp={() => {
        const held = press.current;
        const lands = landing;
        const wasDragged = isDragged;
        letGo();
        if (!held) return;
        if (!wasDragged) return select(held);
        const { tr } = view.state;
        if (lands && moveLine(tr, held.at, line, held.index, lands.to)) {
          view.dispatch(closeHistory(tr));
        }
      }}
      onPointerCancel={letGo}
    >
      <GripVertical />
    </Button>
  );
  return (
    <div ref={grips}>
      {grip("row", over.beside)}
      {grip("column", over.above)}
      {landing && (
        <div
          aria-hidden
          data-slot="line-landing"
          className="pointer-events-none absolute z-20 rounded-full bg-strong"
          style={landing.style}
        />
      )}
    </div>
  );
}

/** Of a table of the text; one that a View draws has its own. */
function overCell(view: EditorView, frame: HTMLElement, target: Element): Over | null {
  const cell = target.closest("td, th");
  if (!cell || !view.dom.contains(cell) || cell.closest(".database-block")) return null;
  const scrolls = cell.closest(".table-scroll");
  if (!scrolls) return null;
  const at = view.posAtDOM(scrolls, 0) - 1;
  const table = view.state.doc.nodeAt(at);
  if (table?.type.name !== "table") return null;
  const place = placeInTable(table, at, view.posAtDOM(cell, 0) - 1);
  const around = frame.getBoundingClientRect();
  const seen = scrolls.getBoundingClientRect();
  const { left, right, top, height } = cell.getBoundingClientRect();
  const middle = (Math.max(left, seen.left) + Math.min(right, seen.right)) / 2;
  return {
    at,
    ...place,
    beside: { left: seen.left - around.left, top: top + height / 2 - around.top },
    above: { left: middle - around.left, top: seen.top - around.top },
  };
}
