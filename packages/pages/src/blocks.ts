// The kinds of block a Page's text has, for the server and the editor alike:
// what each may hold, how it is written as HTML and as Markdown, the signs that make it
// ("# ", "- "), and the looks and links its words can carry. How the editor draws one is
// the web app's (apps/web/src/pages/editor-extensions.ts). A new kind is one more entry here.
// One that changes what documents already kept look like also needs a migration
// (format.ts).

import { webAddress } from "@loom/contract";
import { Mark, mergeAttributes, Node, textblockTypeInputRule, type Extensions } from "@tiptap/core";
import { Blockquote } from "@tiptap/extension-blockquote";
import { Bold } from "@tiptap/extension-bold";
import { Code } from "@tiptap/extension-code";
import { Document } from "@tiptap/extension-document";
import { Heading } from "@tiptap/extension-heading";
import { HorizontalRule } from "@tiptap/extension-horizontal-rule";
import { Italic } from "@tiptap/extension-italic";
import { BulletList, ListItem, OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Strike } from "@tiptap/extension-strike";
import { Text } from "@tiptap/extension-text";
import { attachmentBlocks } from "./attachment-blocks.ts";
import { LineBreak } from "./line-break.ts";
import { linkBlocks } from "./links.ts";
import { CustomBlockInText } from "./custom-block-in-text.ts";
import { NewRowBlock } from "./new-row-block.ts";
import { sectionBlocks } from "./section-blocks.ts";
import { tableBlocks } from "./table-blocks.ts";
import { ViewBlock } from "./view-block.ts";

/** Three sizes. The Page's title is the one heading of the first level, so these start under it. */
const PageHeading = Heading.extend({
  renderHTML({ node, HTMLAttributes }) {
    const level = node.attrs["level"] as number;
    return [`h${level}`, mergeAttributes(HTMLAttributes, { "aria-level": level + 1 }), 0];
  },
}).configure({ levels: [1, 2, 3] });

/** In Markdown a callout is a quote that starts with an emoji and a space. */
const startsWithIcon = /^ {0,3}> +(\p{RGI_Emoji})(?: |\n|$)/v;

/** It holds lines of text alone, so that it is moved and changed as one block. */
const Quote = Blockquote.extend({
  content: "paragraph+",
  renderMarkdown(node, helpers, context) {
    const quote = this.parent?.(node, helpers, context) ?? "";
    // The space after ">" can go: a quote it stays then.
    return startsWithIcon.test(quote) ? quote.replace("> ", ">") : quote;
  },
  parseMarkdown({ raw = "", tokens = [] }, helpers) {
    const lines = (helpers.parseBlockChildren ?? helpers.parseChildren)(tokens);
    const icon = startsWithIcon.exec(raw)?.[1];
    if (icon === undefined) return helpers.createNode("blockquote", {}, lines);
    const words = lines[0]?.content?.[0];
    if (words?.text?.startsWith(icon)) words.text = words.text.slice(icon.length).trimStart();
    return helpers.createNode("callout", { icon }, lines);
  },
});

/** The icon a new callout starts with. */
const calloutIcon = "💡";

/** Lines set apart, with an icon the person picks. As HTML the icon is written out, for other programs. */
const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "paragraph+",
  defining: true,
  addAttributes: () => ({
    icon: {
      default: calloutIcon,
      validate: "string",
      parseHTML: (element) => element.getAttribute("data-callout") || calloutIcon,
      rendered: false,
    },
  }),
  parseHTML: () => [
    {
      tag: "div[data-callout]",
      // The lines are in a part of their own, beside the icon.
      contentElement: (callout: { querySelector: (selector: string) => unknown }) =>
        callout.querySelector("div") ?? callout,
    },
  ],
  renderHTML: ({ node }) => {
    const icon = node.attrs["icon"] as string;
    return ["div", { "data-callout": icon }, ["span", icon], ["div", 0]];
  },
  // A quote that starts with the icon.
  renderMarkdown: (node, { renderChildren }) =>
    `${node.attrs?.["icon"]} ${renderChildren(node.content ?? [], "\n\n")}`
      .split("\n")
      .map((line) => (line === "" ? ">" : `> ${line}`))
      .join("\n"),
});

/** Lines of code: one text with line breaks. "```" and a space make it, or "```ts" with its language. */
const CodeBlock = Node.create({
  name: "codeBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  addAttributes: () => ({
    /** As the highlighter knows it, or as it was pasted. */
    language: {
      default: null,
      validate: "string|null",
      parseHTML: (pre) =>
        /(?:^|\s)lang(?:uage)?-(\S+)/.exec(
          `${pre.className} ${pre.firstElementChild?.className}`,
        )?.[1] ?? null,
      rendered: false,
    },
  }),
  parseHTML: () => [{ tag: "pre", preserveWhitespace: "full" }],
  renderHTML: ({ node }) => {
    const language = node.attrs["language"] as string | null;
    return ["pre", ["code", language ? { class: `language-${language}` } : {}, 0]];
  },
  renderMarkdown: (node, { renderChildren }) => {
    const code = renderChildren(node.content ?? []);
    // Longer than any fence in the code.
    const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map(({ length }) => length));
    const fence = "`".repeat(longest + 1);
    return `${fence}${node.attrs?.["language"] ?? ""}\n${code}\n${fence}`;
  },
  markdownTokenName: "code",
  parseMarkdown: ({ text, lang }, helpers) => {
    const language = /^\S+/.exec(lang ?? "")?.[0] ?? null;
    return helpers.createNode(
      "codeBlock",
      { language },
      text ? [helpers.createTextNode(text)] : [],
    );
  },
  addInputRules() {
    return [
      textblockTypeInputRule({
        find: /^```([\w+#.-]*)\s$/,
        type: this.type,
        getAttributes: ([, language]) => ({ language: language || null }),
      }),
    ];
  },
});

/** Words that lead to a website. An address that isn't one a click may open is refused, here and by the server. */
const WebLink = Mark.create({
  name: "link",
  inclusive: false,
  addAttributes: () => ({
    href: {
      validate: (href: string) => {
        if (webAddress(href) !== href) throw new RangeError("No link may lead there");
      },
      parseHTML: (link) => webAddress(link.getAttribute("href")),
    },
  }),
  parseHTML: () => [
    {
      tag: "a[href]",
      getAttrs: (link) => (webAddress(link.getAttribute("href")) === null ? false : null),
    },
  ],
  renderHTML: ({ mark }) => [
    "a",
    {
      href: webAddress(mark.attrs["href"] as string),
      target: "_blank",
      rel: "noopener noreferrer",
    },
    0,
  ],
  renderMarkdown: (link, { renderChildren }) => {
    const href = String(link.attrs?.["href"]).replaceAll(/[\\()]/g, "\\$&");
    return `[${renderChildren(link.content ?? [])}](${href})`;
  },
  parseMarkdown: ({ raw = "", href, tokens = [] }, helpers) => {
    const address = webAddress(href);
    // One that may lead nowhere keeps its words, the address too.
    return address === null
      ? helpers.createTextNode(raw)
      : helpers.applyMark("link", helpers.parseInline(tokens), { href: address });
  },
});

/**
 * How words can look: "**bold**", "*italic*", "~~struck~~" and "`code`" make them
 * too. Those signs count where they are typed; what is pasted is read as Markdown
 * or is left as it is (apps/web/src/pages/clipboard.ts).
 */
const looks = [Bold, Italic, Strike, Code].map((look) => look.extend({ addPasteRules: () => [] }));

export const pageBlocks: Extensions = [
  Document,
  Paragraph,
  Text,
  LineBreak,
  PageHeading,
  Quote,
  Callout,
  CodeBlock,
  ...tableBlocks,
  ...sectionBlocks,
  ...attachmentBlocks,
  ViewBlock,
  NewRowBlock,
  CustomBlockInText,
  HorizontalRule,
  BulletList,
  OrderedList,
  ListItem,
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => node.firstChild?.textContent || "Empty item" },
  }),
  ...linkBlocks,
  WebLink,
  ...looks,
];
