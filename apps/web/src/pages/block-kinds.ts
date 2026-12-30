// The kinds of block the person picks from: "/" and "+" list them, and a block's
// "Turn into" those that are made from lines. This is the one place that names
// them. A new kind (its node is in `pageBlocks` in @loom/pages) is one more entry.

import { fold } from "@loom/contract";
import { Fragment, type Node, type NodeType, type Schema } from "@tiptap/pm/model";
import {
  Code,
  Columns2,
  Columns3,
  Heading1,
  Heading2,
  Heading3,
  Image,
  Lightbulb,
  List,
  ListChecks,
  ListCollapse,
  ListOrdered,
  Minus,
  Paperclip,
  SquarePlus,
  Table,
  Table2,
  TextQuote,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { EditorState } from "@tiptap/pm/state";
import { hasLines, kindsIn, type Gather, type Held, type Line, type Make } from "./blocks.ts";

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
  /** Holds whole blocks, not their lines. */
  gather?: Gather;
}

/** Something of its own that is put in. */
export interface OwnKind extends Named {
  put: (schema: Schema) => Node;
}

/** Made of files the person picks. */
export interface PickedKind extends Named {
  /** What the browser offers to pick, as for an `<input>`. */
  accept: string;
}

/** Leads on to lists of its own (view-choices.ts), as it needs to know more first. */
export interface LeadingKind extends Named {
  leadsTo: "databases";
  /** What is put in once a Database is picked: a View of it, or a button for new rows in it. */
  puts: "view" | "newRow";
}

export type BlockKind = LineKind | OwnKind | PickedKind | LeadingKind;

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

type Nodes = Record<string, NodeType>;

/** Lines one after the other are one block; what was in one of them comes after it. */
const gathered =
  (blockOf: (lines: readonly Line[], nodes: Nodes, schema: Schema) => Node): Make =>
  (lines, schema) => {
    const made: Node[] = [];
    let open: Line[] = [];
    for (const [index, line] of lines.entries()) {
      open.push(line);
      if (line.inside.length === 0 && index < lines.length - 1) continue;
      made.push(blockOf(open, schema.nodes, schema), ...line.inside);
      open = [];
    }
    return made;
  };

const paragraphsIn = (type: string): Make =>
  gathered((lines, nodes) =>
    nodes[type]!.create(
      null,
      lines.map(({ words }) => nodes["paragraph"]!.create(null, words)),
    ),
  );

/** Code has letters alone, so a link in the words goes. */
const coded = gathered((lines, nodes, schema) => {
  const text = lines.map(({ words }) => words.textBetween(0, words.size)).join("\n");
  return nodes["codeBlock"]!.create(null, text ? schema.text(text) : null);
});

/** The first words are its title, and all that comes after them is in it. */
const folded: Gather = ([first, ...others], { nodes }) => {
  let title = first!.content;
  let inside: Node[];
  if (first!.isTextblock && !first!.type.spec.code) inside = [];
  else if (first!.type.isInGroup("list")) {
    const [item, ...items] = first!.children;
    title = item!.firstChild!.content;
    inside = [
      ...item!.children.slice(1),
      ...(items.length > 0 ? [first!.copy(Fragment.from(items))] : []),
    ];
  } else if (hasLines(first!) && !first!.isTextblock) {
    // A quote, a callout, or a section.
    title = first!.firstChild!.content;
    inside = first!.children.slice(1);
  } else [title, inside] = [Fragment.empty, [first!]];
  const blocks = [...inside, ...others];
  return nodes["fold"]!.create(null, [
    nodes["foldTitle"]!.create(null, title),
    ...(blocks.length > 0 ? blocks : [nodes["paragraph"]!.create()]),
  ]);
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
    make: paragraphsIn("blockquote"),
  },
  {
    id: "callout",
    name: "Callout",
    sign: Lightbulb,
    words: "note box",
    is: ({ type }) => type.name === "callout",
    make: paragraphsIn("callout"),
  },
  {
    id: "code",
    name: "Code",
    sign: Code,
    words: "",
    is: ({ type }) => type.name === "codeBlock",
    make: coded,
  },
  {
    id: "fold",
    name: "Folding section",
    sign: ListCollapse,
    words: "toggle details",
    is: ({ type }) => type.name === "fold",
    make: textMade("paragraph"),
    gather: folded,
  },
];

/** Two columns under a row of headings, and room for two lines. */
function newTable({ nodes }: Schema): Node {
  const row = (cell: string) =>
    nodes["tableRow"]!.create(null, [nodes[cell]!.createAndFill()!, nodes[cell]!.createAndFill()!]);
  return nodes["table"]!.create(null, [row("tableHeader"), row("tableCell"), row("tableCell")]);
}

const newColumns =
  (count: number) =>
  ({ nodes }: Schema): Node =>
    nodes["columns"]!.create(
      null,
      Array.from({ length: count }, () => nodes["column"]!.createAndFill()!),
    );

const ownKinds: readonly OwnKind[] = [
  {
    id: "columns-2",
    name: "2 columns",
    sign: Columns2,
    words: "side by side",
    put: newColumns(2),
  },
  {
    id: "columns-3",
    name: "3 columns",
    sign: Columns3,
    words: "side by side",
    put: newColumns(3),
  },
  { id: "table", name: "Table", sign: Table, words: "rows columns", put: newTable },
  {
    id: "divider",
    name: "Divider",
    sign: Minus,
    words: "line rule",
    put: ({ nodes }) => nodes["horizontalRule"]!.create(),
  },
];

const pickedKinds: readonly PickedKind[] = [
  { id: "picture", name: "Picture", sign: Image, words: "photo image", accept: "image/*" },
  { id: "file", name: "File", sign: Paperclip, words: "attachment pdf upload", accept: "" },
];

const viewKind: LeadingKind = {
  id: "view",
  name: "View of a Database",
  sign: Table2,
  words: "table board database tasks",
  leadsTo: "databases",
  puts: "view",
};

const newRowKind: LeadingKind = {
  id: "new-row",
  name: "Button for new rows",
  sign: SquarePlus,
  words: "add entry form database",
  leadsTo: "databases",
  puts: "newRow",
};

/** What "Turn into" offers. */
export const turnsInto = lineKinds;

/** What blocks are; `now` is missing when they are of several kinds. */
export interface KindNow {
  now: LineKind | undefined;
}

/** The kind these blocks all are, or null when none of them has lines: a table stays one. */
export function kindOf({ doc }: Pick<EditorState, "doc">, blocks: Held): KindNow | null {
  const withLines = kindsIn(doc, blocks).filter(({ block }) => hasLines(block));
  if (withLines.length === 0) return null;
  return { now: turnsInto.find(({ is }) => withLines.every(({ block, list }) => is(block, list))) };
}

/** What "/" and "+" list for these words: by the name, or by what a word of it starts with. */
export function kindsFor(words: string): BlockKind[] {
  const asked = fold(words.trim());
  return [...lineKinds, ...pickedKinds, ...ownKinds, viewKind, newRowKind].filter(
    ({ name, words: more }) =>
      fold(`${name} ${more}`)
        .split(" ")
        .some((word, index, all) => all.slice(index).join(" ").startsWith(asked)),
  );
}
