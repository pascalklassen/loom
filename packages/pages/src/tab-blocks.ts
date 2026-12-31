// Tabs in a Page's text: one block with several tabs, each of which holds blocks as the text
// itself does and has a name and maybe an icon. All of them are in the text; which one shows is
// no part of it: each device keeps that (apps/web/src/pages/shown-tabs.ts).
//
// The name is an attribute and no line of the text, as it stands on a button. So whoever asks
// what a text says goes by `withTabNames`.
//
// Markdown has no sign for them: they are written as `<tabs>` and `<tab>`, as columns are
// (section-blocks.ts).

import { emojiIn, pageIcon } from "@loom/contract";
import { Node, type JSONContent, type MarkdownParseHelpers } from "@tiptap/core";
import { Fragment, type Node as ProseNode } from "@tiptap/pm/model";
import { blocksIn, inTag, outOfTag, tagged, within, type TaggedToken } from "./section-blocks.ts";

const [tabs, tab] = ["tabs", "tab"];

export interface TabAttrs {
  /** Empty for one nobody named. */
  title: string;
  /** As a Page's icon is kept (docs/adr/0026-an-icon-is-one-text.md). */
  icon: string | null;
}

/** What is said of one tab; null for any other node. */
export const tabIn = (node: ProseNode | null | undefined): TabAttrs | null =>
  node?.type.name === tab ? (node.attrs as TabAttrs) : null;

/** Its name where only words can stand, with its icon if that is an emoji. */
export const tabInWords = ({ title, icon }: TabAttrs): string =>
  [emojiIn(icon), title].filter(Boolean).join(" ");

const asTitle = (words: string | undefined): string => (words ?? "").replaceAll(/\s+/g, " ").trim();
const asIcon = (icon: string | undefined): string | null =>
  icon !== undefined && pageIcon.safeParse(icon).success ? icon : null;

const Tabs = Node.create({
  name: tabs,
  group: "block",
  content: `${tab}+`,
  // Nothing goes into one or out of it by Backspace at its edge.
  isolating: true,
  parseHTML: () => [{ tag: "div[data-tabs]" }],
  renderHTML: () => ["div", { "data-tabs": "" }, 0],
  renderMarkdown: ({ content = [] }, { renderChildren }) =>
    ["<tabs>", ...content.map((each) => renderChildren([each])), "</tabs>"].join("\n"),
  markdownTokenizer: tagged(tabs, "tabs"),
  parseMarkdown: (token, helpers) => {
    const all: JSONContent[] = [];
    for (const each of (token as TaggedToken).inside) {
      if (each.type === tab) {
        all.push(tabRead(each as TaggedToken, helpers));
        continue;
      }
      // Whatever an agent wrote between two of them belongs to the one before.
      const blocks = helpers.parseChildren([each]);
      if (blocks.length === 0) continue;
      const before = all.at(-1);
      if (before) before.content = [...before.content!, ...blocks];
      else all.push(helpers.createNode(tab, {}, blocks));
    }
    return all.length > 0 ? helpers.createNode(tabs, {}, all) : [];
  },
});

const Tab = Node.create({
  name: tab,
  content: "block+",
  isolating: true,
  selectable: false,
  addAttributes: () => ({
    title: {
      default: "",
      validate: "string",
      rendered: false,
      parseHTML: (each) => asTitle(each.dataset["tab"]),
    },
    icon: {
      default: null,
      validate: "string|null",
      rendered: false,
      parseHTML: (each) => asIcon(each.dataset["icon"]),
    },
  }),
  parseHTML: () => [
    {
      tag: "div[data-tab]",
      // Its blocks are in a part of their own, under its name.
      contentElement: (each: { querySelector: (selector: string) => unknown }) =>
        each.querySelector("div") ?? each,
    },
  ],
  // Another program shows all of them, each under its name.
  renderHTML: ({ node }) => {
    const { title, icon } = tabIn(node)!;
    const own = { "data-tab": title, ...(icon === null ? {} : { "data-icon": icon }) };
    return ["div", own, ["p", ["strong", tabInWords({ title, icon })]], ["div", 0]];
  },
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) => {
    const { title = "", icon = null } = (attrs ?? {}) as Partial<TabAttrs>;
    const own = [
      ...(title ? [` title="${inTag(asTitle(title))}"`] : []),
      ...(icon ? [` icon="${inTag(icon)}"`] : []),
    ];
    return [`<tab${own.join("")}>`, ...within(content, renderChildren), "</tab>"].join("\n");
  },
  markdownTokenizer: tagged(tab, "tab"),
  // One that an agent wrote by itself.
  parseMarkdown: (token, helpers) =>
    helpers.createNode(tabs, {}, [tabRead(token as TaggedToken, helpers)]),
});

function tabRead({ raw = "", inside }: TaggedToken, helpers: MarkdownParseHelpers): JSONContent {
  const [opening = ""] = /^\s*<tab\b[^<>]*>/i.exec(raw) ?? [];
  const said = (name: string): string | undefined => {
    const [, , words] = new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "is").exec(opening) ?? [];
    return words === undefined ? undefined : outOfTag(words);
  };
  const attrs: TabAttrs = { title: asTitle(said("title")), icon: asIcon(said("icon")?.trim()) };
  return helpers.createNode(tab, { ...attrs }, blocksIn(inside, helpers));
}

/** The same text with the name of each tab as a line over what is in it. */
export function withTabNames(node: ProseNode): ProseNode {
  if (node.isTextblock || node.isLeaf) return node;
  const children = node.children.map(withTabNames);
  const own = tabIn(node);
  if (own?.title) {
    const { schema } = node.type;
    children.unshift(schema.nodes["paragraph"]!.create(null, schema.text(own.title)));
  }
  const isSame =
    children.length === node.childCount && children.every((each, at) => each === node.child(at));
  return isSame ? node : node.copy(Fragment.from(children));
}

export const tabBlocks = [Tabs, Tab];
