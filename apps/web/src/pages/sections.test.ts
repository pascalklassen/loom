import { headingLevelOf, pageSchema } from "@loom/pages";
import { docOf, readMarkdown, pageMarkdown } from "@loom/pages/markdown";
import type { Node } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import { expect, test } from "vitest";
import { turnsInto } from "./block-kinds.ts";
import {
  addColumn,
  around,
  blockAt,
  blocksOf,
  canMove,
  giveLook,
  held,
  landings,
  mark,
  markNext,
  moveBy,
  moveTo,
  remove,
  removeColumn,
  stackColumns,
  turnInto,
} from "./blocks.ts";

// Blocks in a section, in columns and in tabs: each text is written in short, "Title{a b}" a section
// "#Title{a b}" one as large as a heading, "##a" a heading,
// "[a|b c]" columns, "(a|b c)" tabs and "<a b>" blocks with a look, "-a" an item, "_" an empty line; "^" is where the caret stands.

const { nodes } = pageSchema;
const line = (words: string) =>
  nodes["paragraph"]!.create(null, words === "_" ? null : pageSchema.text(words));

function parsed(short: string): Node {
  const tokens = short.match(/[^\s{}[\]()|<>]+|[{}[\]()|<>]/g) ?? [];
  let at = 0;
  const blocks = (...until: string[]): Node[] => {
    const found: Node[] = [];
    while (at < tokens.length && !until.includes(tokens[at]!)) {
      const token = tokens[at++]!;
      if (token === "[") {
        const columns: Node[] = [];
        do columns.push(nodes["column"]!.create(null, blocks("|", "]")));
        while (tokens[at++] === "|");
        found.push(nodes["columns"]!.create(null, columns));
      } else if (token === "(") {
        const tabs: Node[] = [];
        do tabs.push(nodes["tab"]!.create({ title: "Tab" }, blocks("|", ")")));
        while (tokens[at++] === "|");
        found.push(nodes["tabs"]!.create(null, tabs));
      } else if (token === "<") {
        found.push(nodes["styled"]!.create({ look: "Warning" }, blocks(">")));
        at += 1;
      } else if (tokens[at] === "{") {
        at += 1;
        const [, signs, words] = /^(#*)(.*)$/.exec(token)!;
        const level = signs!.length || null;
        const title = words === "_" ? null : pageSchema.text(words!);
        found.push(
          nodes["fold"]!.create(null, [
            nodes["foldTitle"]!.create({ level }, title),
            ...blocks("}"),
          ]),
        );
        at += 1;
      } else if (token.startsWith("#")) {
        const words = token.replace(/^#+/, "");
        const level = token.length - words.length;
        found.push(nodes["heading"]!.create({ level }, pageSchema.text(words)));
      } else if (token.startsWith("-")) {
        const item = nodes["listItem"]!.create(null, line(token.slice(1)));
        const last = found.at(-1);
        if (last?.type.name === "bulletList") {
          found[found.length - 1] = last.copy(last.content.addToEnd(item));
        } else found.push(nodes["bulletList"]!.create(null, item));
      } else found.push(line(token));
    }
    return found;
  };
  return nodes["doc"]!.create(null, blocks());
}

function inShort(node: Node): string {
  const inside = (all: readonly Node[]) => all.map(inShort).join(" ");
  const [first, ...others] = node.children;
  const signs = "#".repeat(headingLevelOf(node.type.name === "fold" ? first! : node) ?? 0);
  switch (node.type.name) {
    case "fold":
      return `${signs}${inShort(first!)}{${inside(others)}}`;
    case "heading":
      return signs + node.textContent;
    case "columns":
      return `[${node.children.map((column) => inside(column.children)).join("|")}]`;
    case "tabs":
      return `(${node.children.map((tab) => inside(tab.children)).join("|")})`;
    case "styled":
      return `<${inside(node.children)}>`;
    case "listItem":
      return `-${inside(node.children)}`;
    default:
      return node.isTextblock ? node.textContent || "_" : inside(node.children);
  }
}

const placeOf = (doc: Node, words: string): number => {
  let found = -1;
  doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === words) found = pos + 1;
  });
  return found;
};

/** Does something with the caret before some words, and says what came of it. */
function after(short: string, words: string, doIt: (tr: Transaction) => unknown): string {
  const doc = parsed(short);
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, placeOf(doc, words)),
  });
  const { tr } = state;
  doIt(tr);
  tr.doc.check();
  return inShort(tr.doc);
}
const move = (by: -1 | 1) => (tr: Transaction) => moveBy(tr, held(tr)!, by);

test("a block is what stands in a section or a column, and a section by its title", () => {
  const doc = parsed("a T{b -c} [d|e]");
  const at = (words: string) => inShort(doc.nodeAt(blockAt(doc, placeOf(doc, words))!)!);
  expect(["a", "T", "b", "c", "d", "e"].map(at)).toEqual(["a", "T{b -c}", "b", "-c", "d", "e"]);
  const all = (shut?: () => boolean) => blocksOf(doc, shut).map((pos) => inShort(doc.nodeAt(pos)!));
  expect(all()).toEqual(["a", "T{b -c}", "b", "-c", "[d|e]", "d", "e"]);
  // What doesn't show isn't gone through.
  expect(all(() => true)).toEqual(["a", "T{b -c}", "[d|e]", "d", "e"]);
});

const look = (name: string | null) => (tr: Transaction) => giveLook(tr, held(tr)!, name);

test("a look goes around a block, an item with its list, and is taken off all of its box", () => {
  expect(after("a x b", "x", look("Income"))).toBe("a <x> b");
  expect(after("a -x -b", "x", look("Income"))).toBe("a <-x -b>");
  expect(after("T{a x} [x2|b]", "b", look("Income"))).toBe("T{a x} [x2|<b>]");
  expect(after("a <x b> c", "b", look("Income"))).toBe("a <x b> c");
  expect(after("a <x b> c", "b", look(null))).toBe("a x b c");
  expect(after("a x", "x", look(null))).toBe("a x");
});

test("blocks are moved into a box with a look, through it and out of it", () => {
  const steps = ["x <a b> c", "<x a b> c", "<a x b> c", "<a b x> c", "<a b> x c"];
  expect(steps.slice(0, -1).map((now) => after(now, "x", move(1)))).toEqual(steps.slice(1));
  expect(steps.slice(1).map((now) => after(now, "x", move(-1)))).toEqual(steps.slice(0, -1));
  const doc = parsed("a <b -c>");
  expect(blocksOf(doc).map((pos) => inShort(doc.nodeAt(pos)!))).toEqual(["a", "<b -c>", "b", "-c"]);
});

const oneByOne = [
  "x T{a} [b|c]",
  "T{x a} [b|c]",
  "T{a x} [b|c]",
  "T{a} x [b|c]",
  "T{a} [x b|c]",
  "T{a} [b x|c]",
  "T{a} [b|x c]",
  "T{a} [b|c x]",
  "T{a} [b|c] x",
];

test("moving goes through sections and columns one place at a time, and back the same way", () => {
  const down = oneByOne.slice(0, -1).map((now) => after(now, "x", move(1)));
  expect(down).toEqual(oneByOne.slice(1));
  const up = oneByOne.slice(1).map((now) => after(now, "x", move(-1)));
  expect(up).toEqual(oneByOne.slice(0, -1));
  const doc = parsed("x T{a}");
  expect(canMove(doc, { from: 0, to: 3 }, -1)).toBe(false);
  // An item takes a list of its own along.
  expect(after("-x T{a}", "x", move(1))).toBe("T{-x a}");
  expect(after("T{-x} b", "x", move(1))).toBe("T{_} -x b");
});

test("a section and a column that lose their last block keep an empty line", () => {
  expect(after("T{x} a", "x", move(-1))).toBe("x T{_} a");
  expect(after("[x|a]", "x", (tr) => remove(tr, held(tr)!))).toBe("[_|a]");
  expect(after("T{x}", "x", (tr) => remove(tr, held(tr)!))).toBe("T{_}");
  expect(after("T{x}", "T", (tr) => remove(tr, held(tr)!))).toBe("_");
});

test("a block can be let go between any two, in sections and columns too", () => {
  const doc = parsed("x T{a} [b|c]");
  const lands = landings(doc, { from: 0, to: 3 }).map((at) => {
    const { tr } = EditorState.create({ doc });
    moveTo(tr, { from: 0, to: 3 }, at);
    return inShort(tr.doc);
  });
  expect([...new Set(lands)]).toEqual(oneByOne);
});

const into = (id: string) => (tr: Transaction) =>
  turnInto(
    tr,
    held(tr)!,
    turnsInto.find((kind) => kind.id === id)!,
  );
const over = (last: string, doIt: (tr: Transaction) => unknown) => (tr: Transaction) => {
  const end = placeOf(tr.doc, last) + last.length;
  tr.setSelection(TextSelection.create(tr.doc, tr.selection.from, end));
  doIt(tr);
  // The words that were selected still are.
  expect(tr.doc.resolve(tr.selection.to).parent.textContent).toBe(last);
};

test("blocks turn into a section as they are, and a section into other kinds", () => {
  expect(after("a b", "a", into("fold"))).toBe("a{_} b");
  expect(after("a b -c d e", "a", over("d", into("fold")))).toBe("a{b -c d} e");
  expect(after("-a -b c", "a", over("b", into("fold")))).toBe("a{-b} c");
  expect(after("z -a -b", "b", into("fold"))).toBe("z -a b{_}");
  expect(after("T{a -b}", "T", into("text"))).toBe("T a -b");
  expect(after("T{a -b} c", "T", into("bullets"))).toBe("-T a -b c");
  // In a column it stays there.
  expect(after("[a b|c]", "a", over("b", into("fold")))).toBe("[a{b}|c]");
  expect(after("T{a -x -b}", "x", into("text"))).toBe("T{a x -b}");
});

test("a heading that folds takes in what is under it, up to the next one that isn't smaller", () => {
  expect(after("a ##T b ###c d ##e", "T", into("fold-2"))).toBe("a ##T{b ###c d} ##e");
  expect(after("##T b #U{c}", "T", into("fold-1"))).toBe("#T{b} #U{c}");
  expect(after("[##T b|c]", "T", into("fold-2"))).toBe("[##T{b}|c]");
  expect(after("##T", "T", into("fold-2"))).toBe("##T{_}");
  // Of several blocks it takes those.
  expect(after("##T b c", "T", over("b", into("fold-2")))).toBe("##T{b} c");
  // Words get the size alone, and it is a heading again with all of that under it.
  expect(after("a b", "a", into("fold-3"))).toBe("###a{_} b");
  expect(after("##T{b ###c} d", "T", into("heading-2"))).toBe("##T b ###c d");
  // A section only gets another title.
  expect(after("T{b} c", "T", into("fold-1"))).toBe("#T{b} c");
  expect(after("#T{b} c", "T", into("fold"))).toBe("T{b} c");
});

const columnsAt = (tr: Transaction) => around(tr.doc, tr.selection.from, "columns")!;

test("columns get one more, and stand under each other once stacked", () => {
  expect(after("[a|x]", "x", (tr) => addColumn(tr, columnsAt(tr)))).toBe("[a|x|_]");
  expect(
    after("z [a b|_|x] y", "x", (tr) => {
      stackColumns(tr, columnsAt(tr));
      expect(tr.selection.$from.parent.textContent).toBe("x");
    }),
  ).toBe("z a b x y");
});

function widthsAfter(short: string, widths: number[], doIt: (tr: Transaction) => void) {
  const { tr } = EditorState.create({ doc: parsed(short) });
  tr.setNodeAttribute(0, "widths", widths);
  doIt(tr);
  tr.doc.check();
  return [inShort(tr.doc), tr.doc.firstChild!.attrs["widths"]];
}
const withoutC = (tr: Transaction) => removeColumn(tr, placeOf(tr.doc, "c") - 2);

test("columns of their own widths keep their proportions as one comes or goes", () => {
  expect(widthsAfter("[a|b]", [8, 4], (tr) => addColumn(tr, 0))).toEqual(["[a|b|_]", [5, 3, 4]]);
  expect(widthsAfter("[a|b|c]", [6, 3, 3], withoutC)).toEqual(["[a|b]", [8, 4]]);
  expect(widthsAfter("[a|b|c]", [3, 3, 6], withoutC)).toEqual(["[a|b]", null]);
});

test("the mark goes on into columns, and takes them whole from one column to the next", () => {
  const { tr } = EditorState.create({ doc: parsed("a [b|c] d") });
  mark(tr);
  const marked = () => inShort(tr.doc.nodeAt(tr.selection.from)!);
  const seen = Array.from({ length: 4 }, () => {
    markNext(tr, 1, false);
    return marked();
  });
  expect(seen).toEqual(["[b|c]", "b", "c", "d"]);
  markNext(tr, -1, false);
  markNext(tr, -1, true);
  expect(marked()).toBe("[b|c]");
});

const throughTabs = ["x (a|b) c", "(x a|b) c", "(a x|b) c", "(a|x b) c", "(a|b x) c", "(a|b) x c"];

test("tabs hold blocks as columns do, and are gone through as those are", () => {
  const down = throughTabs.slice(0, -1).map((now) => after(now, "x", move(1)));
  expect(down).toEqual(throughTabs.slice(1));
  const up = throughTabs.slice(1).map((now) => after(now, "x", move(-1)));
  expect(up).toEqual(throughTabs.slice(0, -1));
  expect(after("(x|a) b", "x", (tr) => remove(tr, held(tr)!))).toBe("(_|a) b");
  expect(after("a (b x|c)", "x", into("fold"))).toBe("a (b x{_}|c)");
  const doc = parsed("a (b|c) d");
  const second = placeOf(doc, "c") - 2;
  const shown = blocksOf(doc, (at) => at === second).map((pos) => inShort(doc.nodeAt(pos)!));
  expect(shown).toEqual(["a", "(b|c)", "b", "d"]);
});

test("a Page of them is said in Markdown and read again", () => {
  const doc = parsed("a T{b [c|-d]} e");
  expect(inShort(docOf(readMarkdown(pageMarkdown(doc, () => ""))))).toBe("a T{b [c|-d]} e");
});
