// How the rows and columns of a plain table move: a faint copy of what its grip drags follows
// the pointer, and after any move each of them glides from where it was to where it is now.

import { TableMap } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";
import { glide, settled, type Lifted } from "@loom/ui/lib/motion";
import { linesIn, type Line } from "./table-editing.ts";

/** A row or column of the table at `at`. */
export interface TableLine {
  at: number;
  line: Line;
  index: number;
}

/** The box that the table at `at` scrolls in, while it is drawn. */
export function tableBox(view: EditorView, at: number): HTMLElement | null {
  const box = view.nodeDOM(at) as HTMLElement | null;
  return view.state.doc.nodeAt(at)?.type.name === "table" && box?.isConnected ? box : null;
}

/** What each row or column is drawn as: the row, or the cells that start in the column. */
export function drawnLines(view: EditorView, at: number, line: Line): HTMLElement[][] {
  const table = view.state.doc.nodeAt(at)!;
  if (line === "row") {
    const rows: HTMLElement[][] = [];
    table.forEach((_, offset) => rows.push([view.nodeDOM(at + 1 + offset) as HTMLElement]));
    return rows;
  }
  const map = TableMap.get(table);
  const columns = Array.from({ length: linesIn(table, line) }, (): HTMLElement[] => []);
  for (const cell of new Set(map.map)) {
    columns[map.findCell(cell).left]!.push(view.nodeDOM(at + 1 + cell) as HTMLElement);
  }
  return columns;
}

/** Where each row or column starts in its table; null for one that no cell starts in. */
function places(view: EditorView, at: number, line: Line) {
  const table = tableBox(view, at)!.querySelector("table")!.getBoundingClientRect();
  return drawnLines(view, at, line).map(([first]) => {
    if (!first) return null;
    const { left, top } = first.getBoundingClientRect();
    return { x: left - table.left, y: top - table.top };
  });
}

/**
 * Makes a change that takes this row or column to the place `to`, and lets all of them glide.
 * One that was dragged comes from where its copy is.
 */
export function glideTableLine(
  view: EditorView,
  { at, line, index }: TableLine,
  to: number,
  change: () => void,
  copy?: Lifted,
): void {
  const before = places(view, at, line);
  change();
  const box = tableBox(view, at);
  if (!box) return;
  const lines = drawnLines(view, at, line);
  for (const each of lines.flat()) settled(each);
  const after = places(view, at, line);
  const table = box.querySelector("table")!.getBoundingClientRect();
  const order = before.map((_, was) => was).filter((was) => was !== index);
  order.splice(to, 0, index);
  for (const [now, was] of order.entries()) {
    const isDragged = was === index && copy !== undefined;
    const corner = isDragged ? copy.corner() : null;
    const from = corner ? { x: corner.x - table.left, y: corner.y - table.top } : before[was];
    const is = after[now];
    if (!from || !is) continue;
    const by = { x: from.x - is.x, y: from.y - is.y };
    for (const each of lines[now]!)
      glide(each, by, isDragged ? { opacity: copy.opacity, zIndex: 1 } : {});
  }
}
