// A Page's text as Markdown, which is how an agent reads it. Each kind of block
// says how it is written (`renderMarkdown` in Tiptap's extensions), so a new one
// comes along by itself if it does. On an entry of its own: no window needs it.

import { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
import { pageBlocks } from "./blocks.ts";

const markdown = new MarkdownManager({ extensions: pageBlocks });

/** What a Page says, without its title. */
export function pageMarkdown(doc: Node): string {
  return markdown.serialize(doc.toJSON()).replaceAll(/^\n+|\n+$/g, "");
}
