// Sections that fold and columns as Markdown: what an agent reads is what it wrote, and
// what it writes otherwise keeps its words.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { looksIn } from "./looking-words.ts";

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

test("a section's title can be a heading", () => {
  const text = `<details>
<summary><h2>What is **left**</h2></summary>

One line.

</details>`;
  const doc = read(text);
  expect(doc.firstChild!.firstChild!.attrs).toEqual({ level: 2 });
  expect(outline(doc)).toEqual([
    "doc",
    ["fold", "foldTitle: What is left", "paragraph: One line."],
  ]);
  expect(written(doc)).toBe(text);
  const titleOf = (summary: string) =>
    read(`<details><summary>${summary}</summary>\n\nIn it.\n\n</details>`).firstChild!.firstChild!;
  // As GitHub has it, over several lines; and one that is smaller than a Page has.
  expect(titleOf('\n  <h3 id="a">Later</h3>\n').toJSON()).toMatchObject({ attrs: { level: 3 } });
  expect(titleOf("<h5>Later</h5>").attrs["level"]).toBe(3);
  expect(titleOf("<h2></h2>").childCount).toBe(0);
  // Beside other words it is no heading of its own.
  expect(titleOf("One <h2>two</h2>").attrs["level"]).toBeNull();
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
  // One column is none, and a fifth goes on in the fourth.
  expect(outline(read(of("a")))).toEqual(["doc", "paragraph: a"]);
  expect(outline(read(of("a", "b", "c", "d", "e")))).toEqual([
    "doc",
    [
      "columns",
      ["column", "paragraph: a"],
      ["column", "paragraph: b"],
      ["column", "paragraph: c"],
      ["column", "paragraph: d", "paragraph: e"],
    ],
  ]);
  expect(read("<details>\n<summary>Never ends</summary>\n\nWords").textContent).toContain("Words");
});

test("columns say how wide they are, and what an agent writes becomes twelfths", () => {
  const widths = (text: string): unknown => read(text).firstChild!.attrs["widths"];
  const wide = columns.replace("<columns>", '<columns widths="8 4">');
  read(wide).check();
  expect(widths(wide)).toEqual([8, 4]);
  expect(written(read(wide))).toBe(wide);

  const said = (own: string, ...all: string[]) =>
    widths(of(...all).replace("<columns>", `<columns ${own}>`));
  expect(said("widths='2 1'", "a", "b")).toEqual([8, 4]);
  expect(said('class="x" widths="25%, 75%"', "a", "b")).toEqual([3, 9]);
  expect(said('widths="1 98 1"', "a", "b", "c")).toEqual([2, 8, 2]);
  // Equal ones need no saying, and others say nothing.
  for (const own of ['widths="6 6"', 'widths="0 12"', 'widths="8"', 'widths="6 3 3"', "widths"]) {
    expect(said(own, "a", "b")).toBeNull();
  }
});

test("blocks with a look of the Page's are written between tags with its name", () => {
  const { nodes } = pageSchema;
  const line = (words = "") =>
    nodes["paragraph"]!.create(null, words ? pageSchema.text(words) : null);
  const styled = (look: string, ...inside: Node[]) => nodes["styled"]!.create({ look }, inside);
  const doc = docOf([
    styled("Warning", line("Mind the gap"), styled('5 < 6 & "so"', line())),
    nodes["columns"]!.create(null, [
      nodes["column"]!.create(null, styled("Income", line("Rent"))),
      nodes["column"]!.create(null, line("b")),
    ]),
  ]);
  expect(written(doc)).toContain('<styled look="Warning">\n\nMind the gap\n\n<styled look="5');
  expect(read(written(doc)).toJSON()).toEqual(doc.toJSON());
  expect([...looksIn(doc)]).toEqual(["Warning", '5 < 6 & "so"', "Income"]);
});

test("a look without a name is nothing around its blocks", () => {
  expect(outline(read("<styled>\n\na\n\n</styled>"))).toEqual(["doc", "paragraph: a"]);
  expect(outline(read("<styled look=' Warning '>\na\n\n- b\n</styled>\nc"))).toEqual([
    "doc",
    ["styled", "paragraph: a", ["bulletList", ["listItem", "paragraph: b"]]],
    "paragraph: c",
  ]);
});
