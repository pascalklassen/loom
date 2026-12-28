// A Page's text as Markdown, which is how an agent reads it. Each kind of block
// says how it is written (`renderMarkdown` in Tiptap's extensions), so a new one
// comes along by itself if it does. On an entry of its own: no window needs it.

import { MarkdownManager } from "@tiptap/markdown";
import type { JSONContent } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { pageAddressOf } from "@loom/contract";
import { pageBlocks } from "./blocks.ts";
import { PageLink } from "./page-link.ts";

const markdown = new MarkdownManager({ extensions: pageBlocks });

/** What a Page says, without its title; `nameOf` says what a link to a Page shows. */
export function pageMarkdown(doc: Node, nameOf: (pageId: string) => string): string {
  const written = withNames(doc.toJSON() as JSONContent, nameOf);
  return markdown.serialize(written).replaceAll(/^\n+|\n+$/g, "");
}

/**
 * The text with each link to a Page as words that lead to its address: so a name is
 * escaped as any words are, and bold words around it stay bold as one.
 */
function withNames(node: JSONContent, nameOf: (pageId: string) => string): JSONContent {
  if (node.type !== PageLink.name) {
    return node.content
      ? { ...node, content: node.content.map((inside) => withNames(inside, nameOf)) }
      : node;
  }
  const id = node.attrs?.["id"] as string;
  const link = { type: "link", attrs: { href: pageAddressOf(id) } };
  return { type: "text", text: nameOf(id), marks: [...(node.marks ?? []), link] };
}
