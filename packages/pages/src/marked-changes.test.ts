// What an old Version shows of what it changed: two texts in, and out one with
// what went struck and what came underlined. "[-gone-]" and "[+come+]" stand for
// words in a line, "-" and "+" in front for a line that is another one whole.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema } from "./format.ts";
import { changedWords, markedChanges, type ChangeMark } from "./marked-changes.ts";
import { stepsBetween } from "./steps-between.ts";

const { nodes } = pageSchema;
const text = (words: string) => (words ? pageSchema.text(words) : null);
/** A line each: "# " a heading, "* " an item of a list, "[ ] " and "[x] " of a checklist. */
function page(...lines: string[]): Node {
  const line = (words: string) => nodes["paragraph"]!.create(null, text(words));
  const blocks: Node[] = [];
  const intoList = (name: string, item: Node) => {
    const last = blocks.at(-1);
    if (last?.type.name === name)
      blocks[blocks.length - 1] = last.copy(last.content.addToEnd(item));
    else blocks.push(nodes[name]!.create(null, item));
  };
  for (const each of lines) {
    const box = /^\[([ x])\] /.exec(each);
    if (each.startsWith("# "))
      blocks.push(nodes["heading"]!.create({ level: 1 }, text(each.slice(2))));
    else if (each.startsWith("* "))
      intoList("bulletList", nodes["listItem"]!.create(null, line(each.slice(2))));
    else if (box) {
      const checked = box[1] === "x";
      intoList("taskList", nodes["taskItem"]!.create({ checked }, line(each.slice(4))));
    } else blocks.push(line(each));
  }
  return nodes["doc"]!.create(null, blocks);
}

function shown({ doc, marks }: { doc: Node; marks: ChangeMark[] }): string[] {
  const lines: string[] = [];
  doc.descendants((node, at) => {
    if (!node.isTextblock) return true;
    const whole = marks.find(({ block, from, to }) => block && from <= at && at < to);
    let line = "";
    let done = at + 1;
    const until = (to: number) => {
      line += doc.textBetween(done, to);
      done = to;
    };
    for (const { from, to, kind } of marks.filter((mark) => !mark.block)) {
      if (from < at || from > at + node.nodeSize) continue;
      until(from);
      const sign = kind === "added" ? "+" : "-";
      line += `[${sign}`;
      until(to);
      line += `${sign}]`;
    }
    until(at + 1 + node.content.size);
    lines.push(whole ? `${whole.kind === "added" ? "+" : "-"} ${line}` : line);
    return false;
  });
  return lines;
}

const cases: [name: string, before: string[], after: string[], shown: string[]][] = [
  ["nothing", ["Bread", "Milk"], ["Bread", "Milk"], ["Bread", "Milk"]],
  ["a word more", ["Buy the bread"], ["Buy the good bread"], ["Buy the [+good +]bread"]],
  ["a word less", ["Buy the good bread"], ["Buy the bread"], ["Buy the [-good -]bread"]],
  [
    "several in a row, as one",
    ["We go home by train today"],
    ["We go home on foot today"],
    ["We go home [-by train-][+on foot+] today"],
  ],
  ["words after a sign", ["Bread"], ["Bread, eggs"], ["Bread[+, eggs+]"]],
  ["a line between", ["One", "Three"], ["One", "Two", "Three"], ["One", "+ Two", "Three"]],
  ["a line gone", ["One", "Two", "Three"], ["One", "Three"], ["One", "- Two", "Three"]],
  ["a line written anew", ["It rains"], ["Sun, at last"], ["- It rains", "+ Sun, at last"]],
  ["the first words", [""], ["Beans by the fence"], ["[+Beans by the fence+]"]],
  ["a line made a heading", ["Plan"], ["# Plan"], ["- Plan", "+ Plan"]],
  [
    "an item more",
    ["* Peas", "* Corn"],
    ["* Peas", "* Beans", "* Corn"],
    ["Peas", "+ Beans", "Corn"],
  ],
  ["a box ticked", ["[ ] Dig", "[ ] Sow"], ["[x] Dig", "[ ] Sow"], ["- Dig", "+ Dig", "Sow"]],
  [
    "a changed line beside a new one",
    ["The editor comes first.", "Links come later."],
    ["Pictures wait.", "The editor itself comes first.", "Links come later."],
    ["+ Pictures wait.", "The editor [+itself +]comes first.", "Links come later."],
  ],
];

test.each(cases)("%s", (_name, before, after, expected) => {
  expect(shown(markedChanges(page(...before), page(...after)))).toEqual(expected);
});

test.each(cases)("the steps between two texts lead from one to the other: %s", (_name, a, b) => {
  for (const [from, to] of [
    [page(...a), page(...b)],
    [page(...b), page(...a)],
  ] as const) {
    let doc = from;
    for (const step of stepsBetween(from, to)) doc = step.apply(doc).doc!;
    expect(doc.toJSON()).toEqual(to.toJSON());
  }
});

test("a title is compared by its words", () => {
  expect(changedWords("Plan for May", "The plan for June")).toEqual([
    { text: "Plan ", kind: "removed" },
    { text: "The plan ", kind: "added" },
    { text: "for ", kind: null },
    { text: "May", kind: "removed" },
    { text: "June", kind: "added" },
  ]);
});

const section = (title: string, ...lines: string[]) =>
  nodes["doc"]!.create(
    null,
    nodes["fold"]!.create(null, [
      nodes["foldTitle"]!.create(null, text(title)),
      ...page(...lines).children,
    ]),
  );

test("a section's new title is that title, changed, and what is in it is compared line by line", () => {
  const [before, after] = [
    section("Costs", "Rent is paid", "Water"),
    section("Bills", "Rent is due", "Water"),
  ];
  expect(shown(markedChanges(before, after))).toEqual([
    "[-Costs-][+Bills+]",
    "Rent is [-paid-][+due+]",
    "Water",
  ]);
  const steps = stepsBetween(before, after);
  expect(steps.length).toBe(2);
});
