// A card: a box around any blocks that a Page has by itself, whatever its style says of cards
// (docs/adr/0017-a-page-style-is-values-not-css.md). It is white with a line around it, or
// filled with one of the colours Loom has. Markdown has no sign for it, so it is written as a
// tag, as the other blocks that hold blocks are (section-blocks.ts).

import { cardColours, type CardColour } from "@loom/contract";
import { Node } from "@tiptap/core";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { blocksIn, tagged, within, type TaggedToken } from "./section-blocks.ts";

const card = "card";

const colourIn = (said: string | undefined): CardColour | null =>
  cardColours.find((colour) => colour === said?.trim().toLowerCase()) ?? null;

export const Card = Node.create({
  name: card,
  group: "block",
  content: "block+",
  defining: true,
  // Nothing goes into one or out of it by Backspace at its edge.
  isolating: true,
  addAttributes: () => ({
    /** Null for the Page's own, with a line around it. */
    colour: {
      default: null,
      validate: (colour: unknown) => {
        if (colour !== null && !cardColours.some((each) => each === colour)) {
          throw new RangeError("No card has such a color");
        }
      },
      rendered: false,
      parseHTML: (box) => colourIn(box.dataset["card"]),
    },
  }),
  parseHTML: () => [{ tag: "div[data-card]" }],
  renderHTML: ({ node }) => ["div", { "data-card": cardColourOf(node) ?? "" }, 0],
  renderMarkdown: ({ attrs, content = [] }, { renderChildren }) => {
    const colour = attrs?.["colour"] as CardColour | null | undefined;
    return [
      colour ? `<card color="${colour}">` : "<card>",
      ...within(content, renderChildren),
      "</card>",
    ].join("\n");
  },
  markdownTokenizer: tagged(card, card),
  parseMarkdown: (token, helpers) => {
    const { inside, raw = "" } = token as TaggedToken;
    const [, colour] = /^\s*<card\s[^<>]*?\bcolou?r\s*=\s*["']([^"'<>]*)["']/i.exec(raw) ?? [];
    return helpers.createNode(card, { colour: colourIn(colour) }, blocksIn(inside, helpers));
  },
});

export const isCard = (node: ProseNode | null | undefined): boolean => node?.type.name === card;

/** What a card is filled with; null for one without a colour, and for any other node. */
export const cardColourOf = (node: ProseNode | null | undefined): CardColour | null =>
  isCard(node) ? (node!.attrs["colour"] as CardColour | null) : null;
