// A plain table as names and rows of words, for the Database that is made of it.

import { webAddress } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { TableMap } from "@tiptap/pm/tables";
import { leafWords } from "./leaf-words.ts";
import type { NameOf } from "./links.ts";

export interface TableRows {
  /** What its first row calls the columns; all empty where that has no names. */
  names: string[];
  rows: string[][];
}

/** A cell that goes over several columns or rows says its words in the first of them. */
export function rowsInTable(table: Node, nameOf: NameOf): TableRows {
  const map = TableMap.get(table);
  const lines = Array.from({ length: map.height }, () => Array<string>(map.width).fill(""));
  const isNamed = table.firstChild!.children.every(({ type }) => type.name === "tableHeader");
  for (const at of new Set(map.map)) {
    const { left, top } = map.findCell(at);
    const words = table
      .nodeAt(at)!
      .children.map((line) => wordsIn(line, nameOf, isNamed && top === 0))
      .filter((each) => each !== "");
    lines[top]![left] = words.join(" ");
  }
  const [first, ...others] = lines;
  return isNamed
    ? { names: first!, rows: others }
    : { names: Array<string>(map.width).fill(""), rows: lines };
}

/** A line's words. The address of a link stands behind them where they don't say it, but in a name. */
function wordsIn(line: Node, nameOf: NameOf, isName: boolean): string {
  let words = "";
  for (const [index, node] of line.children.entries()) {
    words += node.isText ? node.text! : leafWords(node, nameOf);
    const href = addressOf(node);
    if (href === null || isName || addressOf(line.maybeChild(index + 1)) === href) continue;
    // Words of one link that look different are several texts.
    const linked = line.children
      .slice(0, index + 1)
      .reduce((said, each) => (addressOf(each) === href ? said + (each.text ?? "") : ""), "");
    if (webAddress(linked.trim()) !== href) words += ` (${href})`;
  }
  return words.replaceAll(/\s+/g, " ").trim();
}

const addressOf = (node: Node | null): string | null =>
  (node?.marks.find(({ type }) => type.name === "link")?.attrs["href"] as string | undefined) ??
  null;
