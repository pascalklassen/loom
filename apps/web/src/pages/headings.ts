// The headings of a Page's text, as its outline lists them (outline.ts).

import { headingLevelOf } from "@loom/pages";
import type { Node } from "@tiptap/pm/model";

export interface Heading {
  /** Where it starts in the text. */
  at: number;
  /** How far in it stands: 0 for the largest there is in this text. */
  depth: number;
  words: string;
}

/** Those that say something, in their order, also in columns, in sections that are shut, and those that fold one. */
export function headingsIn(doc: Node): Heading[] {
  const found: { at: number; level: number; words: string }[] = [];
  doc.descendants((node, at) => {
    const level = headingLevelOf(node);
    if (level !== null) {
      // One line, with the names of what its links lead to.
      const words = node.textContent.replaceAll(/\s+/g, " ").trim();
      if (words) found.push({ at, level, words });
    }
    return !node.isTextblock;
  });
  const levels = [...new Set(found.map(({ level }) => level))].toSorted((a, b) => a - b);
  return found.map(({ at, level, words }) => ({ at, depth: levels.indexOf(level), words }));
}
