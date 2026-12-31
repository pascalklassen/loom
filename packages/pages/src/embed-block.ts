// A website that shows in a Page's text. The block holds the address the person gave, not
// the one it is shown by (embedded-sites.ts), so that a link to it leads where it always did.
//
// To hold one contacts nobody: a window shows it once the person says so there
// (docs/adr/0023-a-website-shows-in-a-frame-of-its-own.md). As HTML and wherever it is only
// read it is a link, and in the Markdown an agent reads and writes too, with "embed" in the
// place of the link's title.

import { Node, type MarkdownToken } from "@tiptap/core";
import type { Node as PageNode } from "@tiptap/pm/model";

/** How high it stands, but for a video and a player of sound, which have a shape of their own. */
export const embedHeights = ["low", "medium", "high"] as const;
export type EmbedHeight = (typeof embedHeights)[number];

export interface EmbedAttrs {
  address: string;
  height: EmbedHeight;
}

/** Longer than any a person shares. */
const longest = 4000;

/**
 * An address a website can be shown by, written out as the block keeps it; null for any
 * other. One without encryption shows nowhere, and a sign-in in one is nobody's to keep.
 */
export function embedAddress(address: string | null | undefined): string | null {
  const url = URL.parse(address ?? "");
  if (!url || url.protocol !== "https:" || url.username || url.password) return null;
  // As they can stand in a link of Markdown.
  const href = url.href.replaceAll("(", "%28").replaceAll(")", "%29");
  return href.length <= longest ? href : null;
}

/** "youtube.com": what a website is called here. */
export const siteOf = (address: string): string =>
  (URL.parse(address)?.host ?? address).replace(/^www\./, "");

const isHeight = (height: unknown): height is EmbedHeight =>
  embedHeights.includes(height as EmbedHeight);

const line =
  /^ {0,3}\[(?:\\.|[^\\\]\n])*\]\((https:\/\/[^\s")]+) "embed(?:, (\w+))?"\)[ \t]*(?:\n+|$)/;
const lineBelow = new RegExp(`\\n${line.source.slice(1)}`);

export const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  addAttributes: () => ({
    /** Without a default, so none is ever made to fill an empty place. */
    address: {
      isRequired: true,
      validate: (address: unknown) => {
        if (typeof address !== "string" || embedAddress(address) !== address) {
          throw new RangeError("No website is shown from there");
        }
      },
      parseHTML: (link) => embedAddress(link.getAttribute("href")),
      rendered: false,
    },
    height: {
      default: "medium",
      validate: (height: unknown) => {
        if (!isHeight(height)) throw new RangeError("That is no height of a website");
      },
      parseHTML: (link) => {
        const height = link.getAttribute("data-embed");
        return isHeight(height) ? height : "medium";
      },
      rendered: false,
    },
  }),
  parseHTML: () => [
    {
      tag: "a[data-embed]",
      // Before the rule for a link.
      priority: 60,
      getAttrs: (link) => (embedAddress(link.getAttribute("href")) === null ? false : null),
    },
  ],
  renderHTML: ({ node }) => {
    const { address, height } = node.attrs as EmbedAttrs;
    const opens = { target: "_blank", rel: "noopener noreferrer" };
    return ["a", { href: address, "data-embed": height, ...opens }, address];
  },
  renderMarkdown: (node) => {
    const { address, height } = node.attrs as EmbedAttrs;
    return `[${siteOf(address)}](${address} "${height === "medium" ? "embed" : `embed, ${height}`}")`;
  },
  markdownTokenizer: {
    name: "embed",
    level: "block",
    // Right under a line of words it is a block of its own too.
    start: (text) => {
      const at = text.search(lineBelow);
      return at === -1 ? -1 : at + 1;
    },
    tokenize: (text): MarkdownToken | undefined => {
      const [raw, given, height = "medium"] = line.exec(text) ?? [];
      const address = embedAddress(given);
      if (raw === undefined || address === null || !isHeight(height)) return undefined;
      return { type: "embed", raw, website: { address, height } };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("embed", token["website"] as Record<string, unknown>),
});

/** The website a block shows; null for any other block. */
export const embedIn = (node: PageNode | null | undefined): EmbedAttrs | null =>
  node?.type.name === "embed" ? (node.attrs as EmbedAttrs) : null;
