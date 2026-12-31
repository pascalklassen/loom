// Cells on the clipboard: for other programs as text and as a table, and for Loom with what
// each of them holds, in that table, where another program's own cells are words alone.

import { numberLook, option, propertyType, storedValue } from "@loom/contract";
import { cellsAsText, cellsFromText, type CellWords, type CopiedCells } from "@loom/databases";
import { z } from "zod";

const held = z.object({
  columns: z
    .array(
      z.object({
        type: propertyType,
        options: z.array(option).exactOptional(),
        look: numberLook.exactOptional(),
        decimals: z.int().min(0).max(20).exactOptional(),
      }),
    )
    .min(1),
  rows: z
    .array(z.array(z.object({ value: storedValue.nullable(), words: z.string() })).min(1))
    .min(1),
});

/** Marks the table, and holds the cells. */
const mark = "data-loom-cells";

export function onClipboard(cells: CopiedCells): { text: string; html: string } {
  const words = cells.rows.map((row) => row.map((cell) => cell.words));
  const table = document.createElement("table");
  table.setAttribute(mark, JSON.stringify(cells));
  for (const row of words) {
    const line = table.insertRow();
    for (const each of row) line.insertCell().textContent = each;
  }
  return { text: cellsAsText(words), html: table.outerHTML };
}

/** What is pasted, or null where that is no text. */
export function fromClipboard(data: DataTransfer): CopiedCells | CellWords | null {
  return cellsIn(data.getData("text/html")) ?? wordsIn(data.getData("text/plain"));
}

const wordsIn = (text: string) => (text === "" ? null : cellsFromText(text));

function cellsIn(html: string): CopiedCells | null {
  if (!html.includes(mark)) return null;
  const table = new DOMParser().parseFromString(html, "text/html").querySelector(`[${mark}]`);
  try {
    return held.safeParse(JSON.parse(table?.getAttribute(mark) ?? "")).data ?? null;
  } catch {
    return null;
  }
}
