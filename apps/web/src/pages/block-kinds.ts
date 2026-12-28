// The kinds of block the person picks from: "/" and "+" list them, and a block's
// "Turn into" those that are made from lines. This is the one place that names
// them. A new kind (its node is in `pageBlocks` in @loom/pages) is one more entry.

import type { Node, Schema } from "@tiptap/pm/model";
import {
  Heading1,
  Heading2,
  Heading3,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  TextQuote,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { Line, Make } from "./blocks.ts";

interface Named {
  id: string;
  name: string;
  sign: LucideIcon;
  /** What else it is found by. */
  words: string;
}

/** Holds the lines a block has, so any block can be turned into it. */
export interface LineKind extends Named {
  /** Whether a block is one; `list` is what it is an item of. */
  is: (block: Node, list: Node | null) => boolean;
  make: Make;
}

/** Something of its own that is put in. */
export interface OwnKind extends Named {
  put: (schema: Schema) => Node;
}

export type BlockKind = LineKind | OwnKind;

const textMade =
  (type: string, attrs?: Record<string, unknown>): Make =>
  (lines, schema) =>
    lines.flatMap(({ words, inside }) => [schema.nodes[type]!.create(attrs, words), ...inside]);

const heading = (level: 1 | 2 | 3): Pick<LineKind, "is" | "make"> => ({
  is: ({ type, attrs }) => type.name === "heading" && attrs["level"] === level,
  make: textMade("heading", { level }),
});

const listOf = (type: string, item: string): Pick<LineKind, "is" | "make"> => ({
  is: (_block, list) => list?.type.name === type,
  make: (lines, { nodes }) => [
    nodes[type]!.create(
      null,
      lines.map(({ words, inside }) =>
        nodes[item]!.create(null, [nodes["paragraph"]!.create(null, words), ...inside]),
      ),
    ),
  ],
});

/** Lines one after the other are one quote; what was in one comes after it. */
const quoted: Make = (lines, { nodes }) => {
  const made: Node[] = [];
  let open: Line[] = [];
  for (const [index, line] of lines.entries()) {
    open.push(line);
    if (line.inside.length === 0 && index < lines.length - 1) continue;
    const words = open.map((each) => nodes["paragraph"]!.create(null, each.words));
    made.push(nodes["blockquote"]!.create(null, words), ...line.inside);
    open = [];
  }
  return made;
};

const lineKinds: readonly LineKind[] = [
  {
    id: "text",
    name: "Text",
    sign: Type,
    words: "paragraph plain",
    is: ({ type }) => type.name === "paragraph",
    make: textMade("paragraph"),
  },
  { id: "heading-1", name: "Large heading", sign: Heading1, words: "h1 title", ...heading(1) },
  { id: "heading-2", name: "Heading", sign: Heading2, words: "h2", ...heading(2) },
  { id: "heading-3", name: "Small heading", sign: Heading3, words: "h3", ...heading(3) },
  {
    id: "bullets",
    name: "Bullets",
    sign: List,
    words: "list",
    ...listOf("bulletList", "listItem"),
  },
  {
    id: "numbers",
    name: "Numbers",
    sign: ListOrdered,
    words: "list ordered",
    ...listOf("orderedList", "listItem"),
  },
  {
    id: "checklist",
    name: "Checklist",
    sign: ListChecks,
    words: "todo checkbox list",
    ...listOf("taskList", "taskItem"),
  },
  {
    id: "quote",
    name: "Quote",
    sign: TextQuote,
    words: "",
    is: ({ type }) => type.name === "blockquote",
    make: quoted,
  },
];

const ownKinds: readonly OwnKind[] = [
  {
    id: "divider",
    name: "Divider",
    sign: Minus,
    words: "line rule",
    put: ({ nodes }) => nodes["horizontalRule"]!.create(),
  },
];

/** What "Turn into" offers. */
export const turnsInto = lineKinds;

/** What "/" and "+" list for these words: by the name, or by what a word of it starts with. */
export function kindsFor(words: string): BlockKind[] {
  const asked = words.trim().toLowerCase();
  return [...lineKinds, ...ownKinds].filter(({ name, words: more }) =>
    `${name} ${more}`
      .toLowerCase()
      .split(" ")
      .some((word, index, all) => all.slice(index).join(" ").startsWith(asked)),
  );
}
