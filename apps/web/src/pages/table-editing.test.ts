// Moving rows and columns of a plain table: names stay on top, merged cells hold together,
// and only what moves is changed.

import { pageSchema } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { expect, test } from "vitest";
import { canMoveLine, moveLine } from "./table-editing.ts";

type Cell = string | [string, { colspan?: number; rowspan?: number }];
const { nodes } = pageSchema;
/** Words with "#" before them are a name. */
const cellOf = (cell: Cell): Node => {
  const [words, span] = typeof cell === "string" ? [cell, {}] : cell;
  const isName = words.startsWith("#");
  const text = isName ? words.slice(1) : words;
  const lines = nodes["paragraph"]!.create(null, text ? pageSchema.text(text) : null);
  return nodes[isName ? "tableHeader" : "tableCell"]!.create(span, lines);
};
const docOf = (...rows: Cell[][]): Node =>
  nodes["doc"]!.create(null, [
    nodes["table"]!.create(
      null,
      rows.map((row) => nodes["tableRow"]!.create(null, row.map(cellOf))),
    ),
  ]);
const read = (doc: Node): string[] =>
  doc.firstChild!.children.map((row) =>
    row.children
      .map((cell) => `${cell.type.name === "tableHeader" ? "#" : ""}${cell.textContent}`)
      .join(" "),
  );
function moved(doc: Node, ...[line, from, to]: ["row" | "column", number, number]) {
  const { tr } = EditorState.create({ doc });
  const did = moveLine(tr, 0, line, from, to);
  tr.doc.check();
  return { did, tr, now: read(tr.doc) };
}

const plain = docOf(["#A", "#B", "#C"], ["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"]);

test("a row and a column go up and down, near and far", () => {
  expect(moved(plain, "row", 1, 3).now).toEqual(["#A #B #C", "4 5 6", "7 8 9", "1 2 3"]);
  expect(moved(plain, "row", 3, 1).now).toEqual(["#A #B #C", "7 8 9", "1 2 3", "4 5 6"]);
  expect(moved(plain, "column", 0, 2).now).toEqual(["#B #C #A", "2 3 1", "5 6 4", "8 9 7"]);
  expect(moved(plain, "column", 2, 1).now).toEqual(["#A #C #B", "1 3 2", "4 6 5", "7 9 8"]);
});

test("names stay on top, and in the first column", () => {
  expect(moved(plain, "row", 0, 2).now).toEqual(["#1 #2 #3", "4 5 6", "A B C", "7 8 9"]);
  const both = docOf(["#", "#B"], ["#x", "1"], ["#y", "2"]);
  expect(moved(both, "row", 2, 0).now).toEqual(["#y #2", "# B", "#x 1"]);
  expect(moved(both, "column", 1, 0).now).toEqual(["#B #", "#1 x", "#2 y"]);
});

test("what moves is all that changes, so typing beside it stays", () => {
  const { tr } = moved(plain, "row", 2, 1);
  const other = 5;
  expect(tr.mapping.map(other)).toBe(other);
  expect(tr.steps).toHaveLength(2);
});

test("a merged cell holds its rows or columns together, and others go past them", () => {
  const merged = docOf(
    ["a", "b", "c"],
    [["d", { rowspan: 2 }], "e", "f"],
    ["g", "h"],
    [["i", { colspan: 2 }], "j"],
  );
  const table = merged.firstChild!;
  expect(canMoveLine(table, "row", 1, 2)).toBe(false);
  expect(canMoveLine(table, "row", 0, 1)).toBe(false);
  expect(canMoveLine(table, "row", 0, 2)).toBe(true);
  expect(moved(merged, "row", 0, 2).now).toEqual(["d e f", "g h", "a b c", "i j"]);
  expect(moved(merged, "row", 3, 0).now).toEqual(["i j", "a b c", "d e f", "g h"]);
  expect(canMoveLine(table, "column", 0, 1)).toBe(false);
  expect(moved(merged, "column", 2, 0).now).toEqual(["c a b", "f d e", "h g", "j i"]);
  expect(moved(merged, "row", 1, 2).did).toBe(false);
});

test("the caret goes along on its words", () => {
  const state = EditorState.create({ doc: plain });
  let at = 0;
  plain.descendants((node, pos) => void (node.text === "5" && (at = pos)));
  for (const [line, to] of [
    ["row", 3],
    ["column", 0],
  ] as const) {
    const tr = state.tr.setSelection(TextSelection.create(plain, at + 1));
    moveLine(tr, 0, line, line === "row" ? 2 : 1, to);
    expect(tr.selection.$head.parent.textContent).toBe("5");
    expect(tr.selection.$head.parentOffset).toBe(1);
  }
});
