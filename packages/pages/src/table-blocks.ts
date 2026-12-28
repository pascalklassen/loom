// A simple table: rows of cells that hold lines of text. The names of the kinds,
// and `tableRole`, are the ones prosemirror-tables goes by, which the editor uses
// to move and select in it.

import { Node, type NodeConfig } from "@tiptap/core";

const roles: Record<string, string> = {
  table: "table",
  tableRow: "row",
  tableHeader: "header_cell",
  tableCell: "cell",
};

const Table = Node.create({
  name: "table",
  group: "block",
  content: "tableRow+",
  isolating: true,
  extendNodeSchema: ({ name }) => (name in roles ? { tableRole: roles[name] } : {}),
  parseHTML: () => [{ tag: "table" }],
  renderHTML: () => ["table", ["tbody", 0]],
});

const TableRow = Node.create({
  name: "tableRow",
  content: "(tableCell | tableHeader)*",
  parseHTML: () => [{ tag: "tr" }],
  renderHTML: () => ["tr", 0],
});

/** Over how many columns or rows a cell goes: one, but for a table pasted from elsewhere. */
const span = (name: "colspan" | "rowspan") => ({
  default: 1,
  validate: "number",
  parseHTML: (cell: { getAttribute: (name: string) => string | null }) =>
    Math.min(Math.max(Number.parseInt(cell.getAttribute(name) ?? "", 10) || 1, 1), 50),
  renderHTML: ({ [name]: over }: Record<string, unknown>) => (over === 1 ? {} : { [name]: over }),
});

const cell = (name: string, tag: "td" | "th"): NodeConfig => ({
  name,
  content: "paragraph+",
  isolating: true,
  addAttributes: () => ({ colspan: span("colspan"), rowspan: span("rowspan") }),
  parseHTML: () => [{ tag }],
  renderHTML: ({ HTMLAttributes }) => [tag, HTMLAttributes, 0],
});

export const tableBlocks = [
  Table,
  TableRow,
  Node.create(cell("tableHeader", "th")),
  Node.create(cell("tableCell", "td")),
];
