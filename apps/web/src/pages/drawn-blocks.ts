// Where the blocks of a text are drawn, for whoever finds one under the pointer. Blocks in
// columns stand side by side, so there the pointer's height alone doesn't say which.

import type { Node } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { around } from "./blocks.ts";

/** Undefined for what doesn't show, in a section that is folded shut say. */
export function rectAt(view: EditorView, pos: number): DOMRect | undefined {
  const rect = (view.nodeDOM(pos) as HTMLElement | null)?.getBoundingClientRect?.();
  return rect && (rect.width > 0 || rect.height > 0) ? rect : undefined;
}

/** Room beside a column, in which the pointer still means it. */
const beside = 32;

/** The innermost column at this place, by where it starts, or null for the text outside of columns. */
export function columnAt(view: EditorView, x: number, y: number): number | null {
  const find = (node: Node, start: number): number | null => {
    let found: number | null = null;
    node.descendants((each, offset) => {
      if (found !== null || each.isTextblock) return false;
      if (each.type.name !== "columns") return true;
      const at = start + offset;
      const there: { pos: number; column: Node; left: number }[] = [];
      each.forEach((column, inside) => {
        const rect = rectAt(view, at + 1 + inside);
        if (!rect || y < rect.top || y > rect.bottom) return;
        there.push({ pos: at + 1 + inside, column, left: rect.left });
      });
      const under = there.findLast(({ left }) => left - beside <= x) ?? there[0];
      if (under) found = find(under.column, under.pos + 1) ?? under.pos;
      return false;
    });
    return found;
  };
  return find(view.state.doc, 0);
}

/** The tab whose name is at this place, by where it starts, or null. */
export function tabUnder(view: EditorView, x: number, y: number): number | null {
  const name = document
    .elementsFromPoint(x, y)
    .find((each) => each.matches("[data-tab-id]") && view.dom.contains(each));
  const drawn = name?.closest(".tabs-block");
  if (!drawn) return null;
  const nth = [...drawn.querySelectorAll("[data-tab-id]")].indexOf(name!);
  let found: number | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found === null && node.type.name === "tabs" && view.nodeDOM(pos) === drawn) {
      found = pos + 1;
      for (const tab of node.children.slice(0, nth)) found += tab.nodeSize;
    }
    return found === null && !node.isTextblock;
  });
  return found;
}

/** The column that a block is in, by where it starts. */
export const columnOf = (doc: Node, pos: number): number | null => around(doc, pos, "column");

/** The columns that a block is in, or is, by where they start. */
export const columnsAround = (doc: Node, pos: number): number | null =>
  around(doc, pos + 1, "columns");

/** Whether the columns that start here have room beside each other, and don't stand one under the other. */
export function areBeside(view: EditorView, columns: number): boolean {
  const first = view.state.doc.nodeAt(columns)!.firstChild!;
  const [one, next] = [rectAt(view, columns + 1), rectAt(view, columns + 1 + first.nodeSize)];
  return one !== undefined && next !== undefined && next.left > one.left;
}
