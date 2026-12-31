// The grips of a plain table, at the left of the row and over the column under the pointer.
// Dragged, one moves its row or column, and the others make room for it, or a line shows where
// it goes if a merged cell holds some of them together; clicked, it selects it.
// They are for a mouse alone: the block's menu moves both as well, and so does `Alt` with an
// arrow once a whole row or column is selected.

import { t } from "@loom/language";
import { DragHandle } from "@loom/ui/components/drag-handle";
import type { Point } from "@loom/ui/lib/motion";
import { closeHistory } from "@tiptap/pm/history";
import type { EditorView } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { hold } from "../dragging/hold.ts";
import { canMakeRoom, closeRoom, makeRoom, resting } from "../dragging/room.ts";
import { canMoveLine, lineSelected, moveLine, placeInTable, type Line } from "./table-editing.ts";
import { drawnLines, glideTableLine, tableBox, type TableLine } from "./table-motion.ts";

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

/** Where each row or column starts, and where the last one ends. */
function edgesOf(view: EditorView, at: number, line: Line): number[] {
  const [start, end] = line === "row" ? (["top", "bottom"] as const) : (["left", "right"] as const);
  const starts = drawnLines(view, at, line).map(([first]) =>
    // One that no cell starts in is held by those beside it, and nothing lands there.
    first ? resting(first)[start] : Number.NaN,
  );
  const table = tableBox(view, at)!.querySelector("table")!;
  return [...starts, table.getBoundingClientRect()[end]];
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
  { at, line, index }: TableLine,
  { x, y }: Point,
): Landing | null {
  const box = tableBox(view, at);
  if (!box) return null;
  const table = view.state.doc.nodeAt(at)!;
  const seen = box.getBoundingClientRect();
  const pointer = line === "row" ? y : x;
  const places = edgesOf(view, at, line).flatMap((edge, before) => {
    const to = before > index ? before - 1 : before;
    if (Number.isNaN(edge)) return [];
    if (to !== index && !canMoveLine(table, line, index, to)) return [];
    return [{ to, edge, away: Math.abs(edge - pointer) }];
  });
  const nearest = places.toSorted((a, b) => a.away - b.away)[0];
  if (!nearest || nearest.to === index) return null;
  const around = frame.getBoundingClientRect();
  if (line === "row") {
    const style = { top: nearest.edge - around.top - 2, left: seen.left - around.left };
    return { to: nearest.to, style: { ...style, width: seen.width, height: 4 } };
  }
  const left = Math.min(Math.max(nearest.edge, seen.left), seen.right);
  const style = { left: left - around.left - 2, top: seen.top - around.top };
  return { to: nearest.to, style: { ...style, height: seen.height, width: 4 } };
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
  /** Lets go of what is held. */
  const letGo = useRef<(() => void) | null>(null);
  const grips = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const around = frame.current!;
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || letGo.current) return;
      const target = event.target as Element;
      if (grips.current?.contains(target)) return;
      setOver(event.buttons === 0 ? overCell(view, around, target) : null);
    };
    const away = () => {
      if (!letGo.current) setOver(null);
    };
    // What they stand beside may be elsewhere now.
    const changed = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      setOver(null);
      letGo.current?.();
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
      letGo.current?.();
    };
  }, [editor, view, frame]);

  if (!over) return null;
  const select = ({ at, line, index }: TableLine) => {
    // First, as the browser would put a selection of its own over that of the cells.
    view.focus();
    view.dispatch(view.state.tr.setSelection(lineSelected(view.state.doc, at, line, index)));
  };
  const take = (event: React.PointerEvent, held: TableLine) => {
    let lands: Landing | null | undefined;
    let makesRoom = false;
    const lines = () => drawnLines(view, held.at, held.line);
    const end = () => {
      letGo.current = null;
      setLanding(null);
    };
    letGo.current = hold(event.nativeEvent, {
      lifted: () => ({
        elements: lines()[held.index]!,
        within: view.dom.parentElement!,
        className: "page-text",
        leavesGap: canMakeRoom(lines()),
      }),
      started: () => {
        select(held);
        makesRoom = canMakeRoom(lines());
      },
      // It goes to the nearest place, wherever the pointer is.
      isTaken: () => true,
      moved: (pointer) => {
        const was = lands?.to;
        const isFirst = lands === undefined;
        lands = landingAt(view, frame.current!, held, pointer);
        if (!makesRoom) return setLanding(lands);
        if (!isFirst && lands?.to === was) return;
        const all = lines();
        const others = all.map((_, index) => index).filter((index) => index !== held.index);
        makeRoom(all, others.toSpliced(lands?.to ?? held.index, 0, held.index), held.index);
      },
      dropped: (copy) => {
        end();
        const { tr } = view.state;
        if (!lands || !moveLine(tr, held.at, held.line, held.index, lands.to)) {
          if (makesRoom) closeRoom(lines());
          return copy.putBack();
        }
        glideTableLine(view, held, lands.to, () => view.dispatch(closeHistory(tr)), copy);
        copy.drop();
      },
      cancelled: () => {
        end();
        // What it stands in may be gone.
        if (makesRoom && tableBox(view, held.at)) closeRoom(lines());
      },
    });
  };
  const grip = (line: Line, style: React.CSSProperties) => {
    const held = { at: over.at, line, index: over[line] };
    return (
      <DragHandle
        isOnEdge
        data-line={line}
        className="absolute z-10 -translate-1/2 data-[line=column]:rotate-90 in-data-dragging:invisible"
        style={style}
        aria-label={t(`pages.block.${line}Grip`)}
        title={t(`pages.block.${line}Grip`)}
        // The focus stays in the text.
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => take(event, held)}
        onClick={() => select(held)}
      />
    );
  };
  return (
    <div ref={grips}>
      {grip("row", over.beside)}
      {grip("column", over.above)}
      {landing && (
        <div
          aria-hidden
          data-slot="landing"
          className="pointer-events-none absolute z-20 rounded-full bg-landing"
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
