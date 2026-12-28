// The kinds of block a Page's text has, for the server and the editor alike:
// what each may hold, how it is written as HTML, and the signs that make it
// ("# ", "- "). How the editor draws one is the web app's
// (apps/web/src/pages/editor-extensions.ts). A new kind is one more entry here.
// One that changes what documents already kept look like also needs a migration
// (format.ts).

import { mergeAttributes, type Extensions } from "@tiptap/core";
import { Blockquote } from "@tiptap/extension-blockquote";
import { Document } from "@tiptap/extension-document";
import { Heading } from "@tiptap/extension-heading";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Text } from "@tiptap/extension-text";

/** Three sizes. The Page's title is the one heading of the first level, so these start under it. */
const PageHeading = Heading.extend({
  renderHTML({ node, HTMLAttributes }) {
    const level = node.attrs["level"] as number;
    return [`h${level}`, mergeAttributes(HTMLAttributes, { "aria-level": level + 1 }), 0];
  },
}).configure({ levels: [1, 2, 3] });

/** It holds lines of text alone, so that it is moved and changed as one block. */
const Quote = Blockquote.extend({ content: "paragraph+" });

export const pageBlocks: Extensions = [
  Document,
  Paragraph,
  Text,
  PageHeading,
  Quote,
  HorizontalRule,
  BulletList,
  OrderedList,
  ListItem,
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => node.firstChild?.textContent || "Empty item" },
  }),
];
