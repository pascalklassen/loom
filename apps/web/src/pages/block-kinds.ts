// The kinds of block the person picks from: "/" and "+" list them, and a block's
// "Turn into" those that are made from lines. This is the one place that names
// them. A new kind (its node is in `pageBlocks` in @loom/pages) is one more entry.

import { fold, type Day } from "@loom/contract";
import { addDays, remindedOf } from "@loom/databases";
import { inEnglish, t } from "@loom/language";
import {
  dateNode,
  equationBlockNode,
  equationNode,
  headingLevelOf,
  type FoldLevel,
} from "@loom/pages";
import { Fragment, type Node, type NodeType, type Schema } from "@tiptap/pm/model";
import {
  Bell,
  Blocks,
  CalendarDays,
  Code,
  Columns2,
  Columns3,
  Columns4,
  FileText,
  Globe,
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
  PanelTop,
  Paperclip,
  Radical,
  Sigma,
  RefreshCw,
  Square,
  SquarePlus,
  Table,
  Table2,
  TextQuote,
  Type,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import type { EditorState } from "@tiptap/pm/state";
import {
  hasLines,
  kindsIn,
  type Alter,
  type Gather,
  type Held,
  type Line,
  type Make,
} from "./blocks.ts";
import { openingItself } from "./opening-itself.ts";
import type { ViewStep } from "./view-choices.ts";

/** Its name is `pages.kinds` in packages/language, and `kindWords` what else it is found by. */
type KindId =
  | "text"
  | "heading-1"
  | "heading-2"
  | "heading-3"
  | "bullets"
  | "numbers"
  | "checklist"
  | "quote"
  | "callout"
  | "code"
  | "diagram"
  | "fold"
  | "fold-1"
  | "fold-2"
  | "fold-3"
  | "page"
  | "columns-2"
  | "columns-3"
  | "columns-4"
  | "tabs"
  | "synced"
  | "card"
  | "table"
  | "divider"
  | "equation"
  | "equation-in-line"
  | "picture"
  | "file"
  | "date"
  | "reminder"
  | "view"
  | "new-row"
  | "custom-block"
  | "embed";

interface Named {
  id: KindId;
  sign: LucideIcon;
}

/** Holds the lines a block has, so any block can be turned into it. */
export interface LineKind extends Named {
  /** Whether a block is one; `list` is what it is an item of. */
  is: (block: Node, list: Node | null) => boolean;
  make: Make;
  /** Holds whole blocks, not their lines. */
  gather?: Gather;
  alter?: Alter;
}

/** Something of its own that is put in. */
export interface OwnKind extends Named {
  put: (schema: Schema) => Node;
}

/** Makes something in Loom, and is a link to that. */
export interface MakingKind extends Named {
  makes: "page";
}

/** Made of files the person picks. */
export interface PickedKind extends Named {
  /** What the browser offers to pick, as for an `<input>`. */
  accept: string;
}

/** Leads on to lists of its own, as it needs to know more first. */
export interface LeadingKind extends Named {
  leadsTo: ViewStep;
}

/** Stands in the line that is written in, and is no block of its own. */
export interface InLineKind extends Named {
  /** Null while today isn't known. */
  inLine: (schema: Schema, today: Day | undefined) => Node | null;
}

export type BlockKind = InLineKind | LineKind | OwnKind | PickedKind | LeadingKind | MakingKind;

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

/** A quote or a callout. Lists stay in it as they are, unless they are all there is: then each item is a line. */
const boxOf =
  (type: string): Make =>
  (lines, schema) => {
    const keepsLists = lines[0]!.item === undefined;
    const make = gathered((some, nodes) => {
      const inside: Node[] = [];
      let list: Node | null = null;
      for (const { words, item } of some) {
        if (!keepsLists || !item) inside.push(nodes["paragraph"]!.create(null, words));
        else if (item.list === list) {
          const last = inside.at(-1)!;
          inside[inside.length - 1] = last.copy(last.content.addToEnd(item.node));
        } else inside.push(item.list.copy(Fragment.from(item.node)));
        list = item?.list ?? null;
      }
      return nodes[type]!.create(null, inside);
    });
    // What is in an item goes with it.
    const own = (line: Line) => (keepsLists && line.item ? { ...line, inside: [] } : line);
    return make(lines.map(own), schema);
  };

/** Code has letters alone, so a link in the words goes. */
const coded = gathered((lines, nodes, schema) => {
  const text = lines.map(({ words }) => words.textBetween(0, words.size)).join("\n");
  return nodes["codeBlock"]!.create(null, text ? schema.text(text) : null);
});

/** The first words are its title, and all that comes after them is in it. */
const folded = (level: FoldLevel, [first, ...others]: readonly Node[], schema: Schema): Node => {
  const { nodes } = schema;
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
    // A quote or a callout may start with a list.
    if (first!.firstChild!.type.isInGroup("list")) {
      return folded(level, [...first!.children, ...others], schema);
    }
    title = first!.firstChild!.content;
    inside = first!.children.slice(1);
  } else [title, inside] = [Fragment.empty, [first!]];
  const blocks = [...inside, ...others];
  return nodes["fold"]!.create(null, [
    nodes["foldTitle"]!.create({ level }, title),
    ...(blocks.length > 0 ? blocks : [nodes["paragraph"]!.create()]),
  ]);
};

const isFold = (block: Node | null): boolean => block?.type.name === "fold";
/** A section with a title of this size. One of another size stays the section it is, and as open. */
const foldOf = (level: FoldLevel): Pick<LineKind, "is" | "make" | "gather" | "alter"> => ({
  is: (block) => isFold(block) && headingLevelOf(block.firstChild!) === level,
  make: textMade("paragraph"),
  gather: (blocks, schema) => folded(level, blocks, schema),
  alter: (tr, { from, to }) => {
    const block = tr.doc.nodeAt(from);
    if (!isFold(block) || from + block!.nodeSize !== to) return false;
    tr.setNodeAttribute(from + 1, "level", level);
    return true;
  },
});

const lineKinds: readonly LineKind[] = [
  {
    id: "text",
    sign: Type,
    is: ({ type }) => type.name === "paragraph",
    make: textMade("paragraph"),
  },
  { id: "heading-1", sign: Heading1, ...heading(1) },
  { id: "heading-2", sign: Heading2, ...heading(2) },
  { id: "heading-3", sign: Heading3, ...heading(3) },
  {
    id: "bullets",
    sign: List,
    ...listOf("bulletList", "listItem"),
  },
  {
    id: "numbers",
    sign: ListOrdered,
    ...listOf("orderedList", "listItem"),
  },
  {
    id: "checklist",
    sign: ListChecks,
    ...listOf("taskList", "taskItem"),
  },
  {
    id: "quote",
    sign: TextQuote,
    is: ({ type }) => type.name === "blockquote",
    make: boxOf("blockquote"),
  },
  {
    id: "callout",
    sign: Lightbulb,
    is: ({ type }) => type.name === "callout",
    make: boxOf("callout"),
  },
  {
    id: "code",
    sign: Code,
    is: ({ type }) => type.name === "codeBlock",
    make: coded,
  },
  { id: "fold", sign: ListCollapse, ...foldOf(null) },
  { id: "fold-1", sign: ListCollapse, ...foldOf(1) },
  { id: "fold-2", sign: ListCollapse, ...foldOf(2) },
  { id: "fold-3", sign: ListCollapse, ...foldOf(3) },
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

/** Three of them, as a row of one or two says little of what it is for. */
const newTabs = ({ nodes }: Schema): Node =>
  nodes["tabs"]!.create(
    null,
    [1, 2, 3].map((nth) => nodes["tab"]!.createAndFill({ title: t("pages.tabs.nth", { nth }) })!),
  );

const ownKinds: readonly OwnKind[] = [
  {
    id: "columns-2",
    sign: Columns2,
    put: newColumns(2),
  },
  {
    id: "columns-3",
    sign: Columns3,
    put: newColumns(3),
  },
  {
    id: "columns-4",
    sign: Columns4,
    put: newColumns(4),
  },
  {
    id: "synced",
    sign: RefreshCw,
    put: ({ nodes }) => nodes["synced"]!.createAndFill({ id: globalThis.crypto.randomUUID() })!,
  },
  { id: "card", sign: Square, put: ({ nodes }) => nodes["card"]!.createAndFill()! },
  { id: "table", sign: Table, put: newTable },
  // Behind the table, so that "/tab" and Enter make that as before.
  { id: "tabs", sign: PanelTop, put: newTabs },
  {
    id: "divider",
    sign: Minus,
    put: ({ nodes }) => nodes["horizontalRule"]!.create(),
  },
  {
    id: "diagram",
    sign: Workflow,
    put: (schema) =>
      schema.nodes["codeBlock"]!.create(
        { language: "mermaid" },
        schema.text(t("pages.diagram.first")),
      ),
  },
  { id: "equation", sign: Sigma, put: (schema) => openingItself(equationBlockNode(schema, "")) },
];

const pickedKinds: readonly PickedKind[] = [
  { id: "picture", sign: Image, accept: "image/*" },
  { id: "file", sign: Paperclip, accept: "" },
];

const dated =
  (value: (today: Day) => string): InLineKind["inLine"] =>
  (schema, today) =>
    today === undefined ? null : dateNode(schema, value(today));

const inLineKinds: readonly InLineKind[] = [
  {
    id: "equation-in-line",
    sign: Radical,
    inLine: (schema) => openingItself(equationNode(schema, "")),
  },
  { id: "date", sign: CalendarDays, inLine: dated((today) => today) },
  {
    id: "reminder",
    sign: Bell,
    inLine: dated((today) => remindedOf(addDays(today, 1), { before: 0, at: "09:00" })),
  },
];

const viewKind: LeadingKind = {
  id: "view",

  sign: Table2,

  leadsTo: { is: "databases", puts: "view" },
};

const newRowKind: LeadingKind = {
  id: "new-row",

  sign: SquarePlus,

  leadsTo: { is: "databases", puts: "newRow" },
};

const customBlockKind: LeadingKind = {
  id: "custom-block",
  sign: Blocks,
  leadsTo: { is: "blocks" },
};

const embedKind: LeadingKind = { id: "embed", sign: Globe, leadsTo: { is: "website" } };

/** An empty Page inside this one, with a link to it here. */
export const pageKind: MakingKind = { id: "page", sign: FileText, makes: "page" };

/** Whether it is a list, which can stand among the lines of a quote or a callout. */
export const isListKind = ({ id }: Named): boolean =>
  id === "bullets" || id === "numbers" || id === "checklist";

/** What "Turn into" offers of kinds; `pageKind` stands beside them. */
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

export const nameOfKind = ({ id }: Named): string => t(`pages.kinds.${id}`);

/** What it is found by, in the person's language and in English, which other apps have taught. */
const wordsOf = ({ id }: Named): string =>
  [t, inEnglish]
    .flatMap((say) => [say(`pages.kinds.${id}`), say(`pages.kindWords.${id}`)])
    // Where a language has no more words, it answers with what was asked for.
    .filter((words) => words !== `pages.kindWords.${id}`)
    .join(" ");

/** What "/" and "+" list for these words: by the name, or by what a word of it starts with. */
export function kindsFor(words: string): BlockKind[] {
  const asked = fold(words.trim());
  return [
    ...lineKinds,
    pageKind,
    ...pickedKinds,
    embedKind,
    ...ownKinds,
    ...inLineKinds,
    viewKind,
    newRowKind,
    customBlockKind,
  ].filter((kind) =>
    fold(wordsOf(kind))
      .split(" ")
      .some((word, index, all) => all.slice(index).join(" ").startsWith(asked)),
  );
}
