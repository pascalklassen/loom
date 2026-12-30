// Sections that fold and columns as Markdown: what an agent reads is what it wrote, and
// what it writes otherwise keeps its words.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";

const read = (text: string): Node => docOf(readMarkdown(text));
const written = (doc: Node): string => pageMarkdown(doc, () => "Link");
/** The kinds of its blocks, with the words of those that have some. */
const outline = (node: Node): unknown =>
  node.isTextblock
    ? `${node.type.name}: ${node.textContent}`
    : [node.type.name, ...node.children.map(outline)];

const fold = `<details>
<summary>What is **left**</summary>

One line.

- a
- b

</details>`;
const columns = `<columns>
<column>

## Left

One.

</column>
<column>

> 💡 Two.

</column>
</columns>`;

test("both are read as they are written, in one another too", () => {
  const nested = `<details>
<summary>Outer</summary>

${columns}

${fold}

</details>`;
  for (const text of [fold, columns, nested, `Before\n\n${fold}\n\n${columns}\n\nAfter`]) {
    const doc = read(text);
    doc.check();
    expect(written(doc)).toBe(text);
  }
  expect(outline(read(`${fold}\n\n${columns}`))).toEqual([
    "doc",
    [
      "fold",
      "foldTitle: What is left",
      "paragraph: One line.",
      ["bulletList", ["listItem", "paragraph: a"], ["listItem", "paragraph: b"]],
    ],
    [
      "columns",
      ["column", "heading: Left", "paragraph: One."],
      ["column", ["callout", "paragraph: Two."]],
    ],
  ]);
});

test("empty lines and empty titles in them stay", () => {
  const { nodes } = pageSchema;
  const line = (words = "") =>
    nodes["paragraph"]!.create(null, words ? pageSchema.text(words) : null);
  const doc = docOf([
    nodes["fold"]!.create(null, [nodes["foldTitle"]!.create(), line()]),
    nodes["fold"]!.create(null, [
      nodes["foldTitle"]!.create(),
      line("a"),
      line(),
      line("b"),
      line(),
    ]),
    nodes["columns"]!.create(null, [
      nodes["column"]!.create(null, line()),
      nodes["column"]!.create(null, [line(), line("c")]),
    ]),
  ]);
  expect(read(written(doc)).toJSON()).toEqual(doc.toJSON());
});

test("a tag in words or in code ends nothing", () => {
  const { nodes } = pageSchema;
  const words = "It ends with </details> and starts with <details>";
  const doc = docOf([
    nodes["paragraph"]!.create(null, pageSchema.text(words)),
    nodes["fold"]!.create(null, [
      nodes["foldTitle"]!.create(null, pageSchema.text("About </summary> & </details>")),
      nodes["codeBlock"]!.create(null, pageSchema.text("<details>\n</details>\n</details>")),
      nodes["paragraph"]!.create(null, pageSchema.text(words)),
      nodes["paragraph"]!.create(null, pageSchema.text("</details>", [pageSchema.mark("code")])),
    ]),
  ]);
  expect(read(written(doc)).toJSON()).toEqual(doc.toJSON());
});

const of = (...all: string[]) =>
  `<columns>\n${all.map((words) => `<column>\n${words}\n</column>`).join("\n")}\n</columns>`;

test("what an agent writes otherwise keeps its words", () => {
  // As GitHub's own examples have it: open, without empty lines, right under words.
  expect(
    outline(read("Look:\n<details open><summary>More</summary>\nIn it.\n</details>\nAfter")),
  ).toEqual([
    "doc",
    "paragraph: Look:",
    ["fold", "foldTitle: More", "paragraph: In it."],
    "paragraph: After",
  ]);
  expect(outline(read("<details>\n\nNo title.\n\n</details>"))).toEqual([
    "doc",
    ["fold", "foldTitle: ", "paragraph: No title."],
  ]);
  // One column is none, and a fourth goes on in the third.
  expect(outline(read(of("a")))).toEqual(["doc", "paragraph: a"]);
  expect(outline(read(of("a", "b", "c", "d")))).toEqual([
    "doc",
    [
      "columns",
      ["column", "paragraph: a"],
      ["column", "paragraph: b"],
      ["column", "paragraph: c", "paragraph: d"],
    ],
  ]);
  expect(read("<details>\n<summary>Never ends</summary>\n\nWords").textContent).toContain("Words");
});
