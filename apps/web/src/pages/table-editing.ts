// Working in a table: Tab goes from cell to cell, and rows and columns are added
// and removed beside the cell the caret is in. Moving and selecting across cells is
// prosemirror-tables'.

import { Extension } from "@tiptap/core";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { Selection, TextSelection } from "@tiptap/pm/state";
import {
  addColumn,
  addRow,
  cellAround,
  goToNextCell,
  isInTable,
  removeColumn,
  removeRow,
  selectedRect,
  tableEditing,
  TableMap,
} from "@tiptap/pm/tables";
import type { NodeView } from "@tiptap/pm/view";
import { MarkedBlocks, remove } from "./blocks.ts";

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
  // Backspace behind a table holds it whole, as any other block, and not all of its cells.
  addProseMirrorPlugins: () => [tableEditing({ allowTableNodeSelection: true })],
});
