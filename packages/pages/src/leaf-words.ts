// What stands in a line and is no text says where only words count.

import type { LinesSaid } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import type { Node } from "@tiptap/pm/model";
import { dateValueIn } from "./dates-in-text.ts";
import { equationIn } from "./equations.ts";
import { saysBreak } from "./line-break.ts";
import { linkTargetOf, type NameOf } from "./links.ts";

/** A link its name, a Date the whole of it, an equation its TeX, a line break another line; "" for anything else. */
export function leafWords(leaf: Node, nameOf: NameOf): string {
  const to = linkTargetOf(leaf);
  if (to) return nameOf(to, leaf.attrs["words"] as LinesSaid | null | undefined);
  const date = dateValueIn(leaf);
  if (date !== null) return dateInWords(date);
  return equationIn(leaf) ?? saysBreak(leaf);
}
