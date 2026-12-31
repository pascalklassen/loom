// What a card shows of a Page: the first picture in its text, wherever that stands, and the
// words it begins with.

import type { PageGlance } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { attachmentOf } from "./attachment-blocks.ts";
import { leafWords } from "./leaf-words.ts";
import type { NameOf } from "./links.ts";
import { withTabNames } from "./tab-blocks.ts";

/** More than any card has room for. */
const mostLetters = 400;

export function glanceAt(doc: Node, nameOf: NameOf): Omit<PageGlance, "id"> {
  let picture: PageGlance["picture"] = null;
  doc.descendants((node) => {
    if (picture === null && node.type.name === "picture") {
      const { id, name } = attachmentOf(node)!;
      picture = { id, name };
    }
    return picture === null;
  });
  // A file's name says little about the Page it is in.
  const named = withTabNames(doc);
  const words = named
    .textBetween(0, named.content.size, "\n", (node) => leafWords(node, nameOf))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join("\n");
  return { picture, words: words.slice(0, mostLetters) };
}
