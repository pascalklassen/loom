// Working in a table: Tab goes from cell to cell, and rows and columns are added, moved
// and removed beside the cell the caret is in. Moving the caret and selecting across cells is
// prosemirror-tables'.

import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import {
  addColumn,
  addRow,
  cellAround,
  CellSelection,
  goToNextCell,
  isInTable,
  removeColumn,
  removeRow,
  selectedRect,
  tableEditing,
  TableMap,
} from "@tiptap/pm/tables";
import type { Node } from "@tiptap/pm/model";
import type { NodeView } from "@tiptap/pm/view";
import { MarkedBlocks, remove, reselect } from "./blocks.ts";

/** Where the cell starts that the caret is in, if it is in the table at `table`, marked or not. */
export function cellIn({ doc, selection }: EditorState, table: number): number | null {
  const caret = selection instanceof MarkedBlocks ? selection.caret : selection.head;
  const node = doc.nodeAt(table);
  if (node?.type.name !== "table" || caret === null) return null;
  if (caret <= table || caret >= table + node.nodeSize) return null;
  return cellAround(doc.resolve(caret))?.pos ?? null;
}

export type TableChange = "add-row" | "add-column" | "remove-row" | "remove-column";

/** Changes the table at `at` beside its cell at `cell`. Without its last row or column it goes. */
export function changeTable(tr: Transaction, at: number, cell: number, change: TableChange): void {
  const table = tr.doc.nodeAt(at)!;
  const map = TableMap.get(table);
  const { left, right, top, bottom } = map.findCell(cell - at - 1);
  const around = { map, table, tableStart: at + 1, left, right, top, bottom };
  if (change === "add-row") addRow(tr, around, bottom);
  else if (change === "add-column") addColumn(tr, around, right);
  else {
    const isRow = change === "remove-row";
    if ((isRow ? map.height : map.width) === 1) {
      remove(tr, { from: at, to: at + table.nodeSize });
      return;
    }
    if (isRow) removeRow(tr, around, top);
    else removeColumn(tr, around, left);
    caretInto(tr, at, top, left);
  }
}

/** Puts the caret at the end of the cell that is now at this row and column, or the nearest one. */
function caretInto(tr: Transaction, at: number, row: number, column: number): void {
  const table = tr.doc.nodeAt(at)!;
  const map = TableMap.get(table);
  const cell =
    at + 1 + map.map[Math.min(row, map.height - 1) * map.width + Math.min(column, map.width - 1)]!;
  const end = tr.doc.resolve(cell + tr.doc.nodeAt(cell)!.nodeSize - 1);
  const { head } = Selection.near(end, -1);
  tr.setSelection(
    tr.selection instanceof MarkedBlocks
      ? new MarkedBlocks(tr.doc, at, at, head)
      : TextSelection.create(tr.doc, head),
  );
}

// ---------------------------------------------------------------- moving rows and columns

/** Rows are moved up and down, columns to the left and right. */
export type Line = "row" | "column";

/** How many there are. */
export const linesIn = (table: Node, line: Line): number =>
  TableMap.get(table)[line === "row" ? "height" : "width"];

/** Whether the row or column can go there: a cell that goes over several holds them together. */
export function canMoveLine(table: Node, line: Line, from: number, to: number): boolean {
  if (from === to || to < 0 || to >= linesIn(table, line)) return false;
  const map = TableMap.get(table);
  const [low, high] = [Math.min(from, to), Math.max(from, to)];
  return map.map.every((cell) => {
    const { top, bottom, left, right } = map.findCell(cell);
    const [start, end] = line === "row" ? [top, bottom] : [left, right];
    const holdsMoved = end - start > 1 && start <= from && end > from;
    const isApart = end <= low || start > high;
    return !holdsMoved && (isApart || (start >= low && end <= high + 1));
  });
}

/** The row and column where the cell at `cell` starts. */
export function placeInTable(
  table: Node,
  at: number,
  cell: number,
): { row: number; column: number } {
  const { top, left } = TableMap.get(table).findCell(cell - at - 1);
  return { row: top, column: left };
}

/**
 * Takes a row or column of the table at `at` to the place `to`. Names stay where names are: a
 * row that comes on top of them has them, and theirs is a row like the others.
 */
export function moveLine(
  tr: Transaction,
  at: number,
  line: Line,
  from: number,
  to: number,
): boolean {
  const table = tr.doc.nodeAt(at)!;
  if (!canMoveLine(table, line, from, to)) return false;
  const map = TableMap.get(table);
  const { selection } = tr;
  const steps = tr.steps.length;
  /** What goes, by where it was, and the row it is in. */
  const moved = line === "row" ? [rowAt(table, from)] : cellsOfColumn(table, from);
  // From the last on, so that the places of those before it stay.
  for (const { pos, node, row } of moved.toReversed()) {
    const into =
      line === "row"
        ? rowAt(table, to).pos + (to > from ? table.child(to).nodeSize : 0)
        : map.positionAt(row, to > from ? to + 1 : to, table);
    const [goes, lands] = [at + 1 + pos, at + 1 + into];
    if (lands > goes) tr.insert(lands, node).delete(goes, goes + node.nodeSize);
    else tr.delete(goes, goes + node.nodeSize).insert(lands, node);
  }
  const mapped = tr.mapping.slice(steps);
  keepKinds(tr, at, table);

  const now = tr.doc.nodeAt(at)!;
  const placed = (pos: number): number => {
    const was = moved.find((each) => {
      const start = at + 1 + each.pos;
      return pos >= start && pos < start + each.node.nodeSize;
    });
    if (!was) return mapped.map(pos);
    const start =
      line === "row" ? rowAt(now, to).pos : TableMap.get(now).positionAt(was.row, to, now);
    return start + pos - was.pos;
  };
  if (selection instanceof CellSelection) tr.setSelection(lineSelected(tr.doc, at, line, to));
  else reselect(tr, selection, placed);
  return true;
}

interface InTable {
  /** From the start of what is in the table. */
  pos: number;
  node: Node;
  row: number;
}

function rowAt(table: Node, row: number): InTable {
  const before = table.children.slice(0, row);
  return { pos: before.reduce((sum, each) => sum + each.nodeSize, 0), node: table.child(row), row };
}

/** The cells that start in this column, from top to bottom. */
function cellsOfColumn(table: Node, column: number): InTable[] {
  const map = TableMap.get(table);
  return map
    .cellsInRect({ left: column, right: column + 1, top: 0, bottom: map.height })
    .map((pos) => ({ pos, node: table.nodeAt(pos)!, row: map.findCell(pos).top }));
}

/** A cell with a name, or one without, is that by its place in the table and not by its words. */
function keepKinds(tr: Transaction, at: number, before: Node): void {
  const [was, now] = [TableMap.get(before), TableMap.get(tr.doc.nodeAt(at)!)];
  const table = tr.doc.nodeAt(at)!;
  for (const cell of new Set(now.map)) {
    const { top, left } = now.findCell(cell);
    const { type } = before.nodeAt(was.map[top * was.width + left]!)!;
    const node = table.nodeAt(cell)!;
    if (node.type !== type) tr.setNodeMarkup(at + 1 + cell, type, node.attrs);
  }
}

/** All the cells of a row or column selected. */
export function lineSelected(doc: Node, at: number, line: Line, index: number): CellSelection {
  const table = doc.nodeAt(at)!;
  const { map, width } = TableMap.get(table);
  const cell = doc.resolve(at + 1 + map[line === "row" ? index * width : index]!);
  return line === "row" ? CellSelection.rowSelection(cell) : CellSelection.colSelection(cell);
}

/** The row or column that is selected as a whole, when it is one and not all of the table. */
export function selectedLine({
  selection,
}: Pick<EditorState, "selection">): { at: number; line: Line; index: number } | null {
  if (!(selection instanceof CellSelection)) return null;
  const table = selection.$anchorCell.node(-1);
  const start = selection.$anchorCell.start(-1);
  const map = TableMap.get(table);
  const { left, right, top, bottom } = map.rectBetween(
    selection.$anchorCell.pos - start,
    selection.$headCell.pos - start,
  );
  const [isRow, isColumn] = [selection.isRowSelection(), selection.isColSelection()];
  if (isRow === isColumn) return null;
  const [index, end] = isRow ? [top, bottom] : [left, right];
  return end - index === 1 ? { at: start - 1, line: isRow ? "row" : "column", index } : null;
}

// ---------------------------------------------------------------- the editor's own

/** It scrolls sideways by itself, so that a wide one leaves the Page as it is. */
export function tableView(): NodeView {
  const dom = document.createElement("div");
  dom.className = "table-scroll";
  // Reached with the caret, as the text around it is.
  dom.setAttribute("contenteditable", "inherit");
  const contentDOM = document.createElement("tbody");
  dom.appendChild(document.createElement("table")).appendChild(contentDOM);
  return { dom, contentDOM };
}

export const TableEditing = Extension.create({
  name: "tableEditing",
  // Before a list's Tab.
  priority: 200,
  addKeyboardShortcuts: () => ({
    Tab: ({ editor: { state, view } }) => {
      if (!isInTable(state)) return false;
      if (goToNextCell(1)(state, view.dispatch)) return true;
      const { tr } = state;
      const cell = selectedRect(state);
      const end = cell.tableStart + cell.table.content.size;
      addRow(tr, cell, cell.map.height);
      view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(end + 1))).scrollIntoView());
      return true;
    },
    "Shift-Tab": ({ editor: { state, view } }) => {
      if (!isInTable(state)) return false;
      goToNextCell(-1)(state, view.dispatch);
      return true;
    },
  }),
  addProseMirrorPlugins: () => [
    // Selected cells stay so when the browser says once more what it has selected under them.
    new Plugin({
      props: {
        createSelectionBetween({ state: { selection } }, $anchor, $head) {
          const isIt = $anchor.pos === selection.anchor && $head.pos === selection.head;
          return isIt && selection instanceof CellSelection ? selection : null;
        },
      },
    }),
    // Backspace behind a table holds it whole, as any other block, and not all of its cells.
    tableEditing({ allowTableNodeSelection: true }),
  ],
});
