// A link to another Page, in the words of a line. It holds the Page's id and nothing
// else, so it leads there and shows its current name whatever is renamed or moved.
// Whoever draws or reads the text brings the names: here none is known.

import { pageId } from "@loom/contract";
import { Node as Block } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";

const name = "pageLink";

const isPageId = (id: unknown): boolean => pageId.safeParse(id).success;

export const PageLink = Block.create({
  name,
  group: "inline",
  inline: true,
  atom: true,
  // The caret goes past it as past a letter. Held whole it would be taken for a block.
  selectable: false,
  addAttributes: () => ({
    id: {
      validate: (id: unknown) => {
        if (!isPageId(id)) throw new RangeError("No Page has such an id");
      },
      parseHTML: (link) => link.getAttribute("data-page"),
    },
  }),
  parseHTML: () => [
    {
      tag: "a[data-page]",
      // Before the link to a website, which is an `a` too.
      priority: 60,
      getAttrs: (link) => (isPageId(link.getAttribute("data-page")) ? null : false),
    },
  ],
  renderHTML: ({ node }) => ["a", { "data-page": node.attrs["id"] as string }],
  // One sign for the rules on what is typed, which count by it where the words are.
  renderText: () => "\ufffc",
});

/** The Page a node of the text links to, if it is such a link. */
export const linkedPage = (node: Node): string | null =>
  node.type.name === name ? (node.attrs["id"] as string) : null;

/** The Pages a text links to, each once, in an order of their own. */
export function pagesLinkedIn(doc: Node): string[] {
  const found = new Set<string>();
  doc.descendants((node) => {
    const id = linkedPage(node);
    if (id !== null) found.add(id);
  });
  return [...found].toSorted();
}
