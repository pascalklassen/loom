// Tabs as Markdown: what an agent reads is what it wrote, and what it writes otherwise keeps
// its words. And what a text with tabs says.

import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { glanceAt } from "./glance.ts";
import { pageSchema, pageText } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { tabIn } from "./tab-blocks.ts";
import { markdownFile, writtenOut } from "./written-out.ts";

const read = (text: string): Node => docOf(readMarkdown(text));
const written = (doc: Node): string => pageMarkdown(doc, () => "Link");
/** The kinds of its blocks, with the words of those that have some, and the names of tabs. */
const outline = (node: Node): unknown => {
  if (node.isTextblock) return `${node.type.name}: ${node.textContent}`;
  const tab = tabIn(node);
  const name = tab ? `tab ${tab.icon ?? "-"} ${tab.title}`.trimEnd() : node.type.name;
  return [name, ...node.children.map(outline)];
};

const tabs = `<tabs>
<tab title="Do" icon="✅">

Keep it **short**.

- a
- b

</tab>
<tab title="Don't" icon=":circle-x/red:">

<columns>
<column>

Left

</column>
<column>

Right

</column>
</columns>

</tab>
<tab>

&nbsp;

</tab>
</tabs>`;

test("tabs are read as they are written, in one another and in other blocks too", () => {
  const nested = `<details>
<summary>Outer</summary>

<tabs>
<tab title="One">

${tabs}

</tab>
</tabs>

</details>`;
  for (const text of [tabs, nested, `Before\n\n${tabs}\n\nAfter`]) {
    const doc = read(text);
    doc.check();
    expect(written(doc)).toBe(text);
  }
  expect(outline(read(tabs))).toEqual([
    "doc",
    [
      "tabs",
      [
        "tab ✅ Do",
        "paragraph: Keep it short.",
        ["bulletList", ["listItem", "paragraph: a"], ["listItem", "paragraph: b"]],
      ],
      [
        "tab :circle-x/red: Don't",
        ["columns", ["column", "paragraph: Left"], ["column", "paragraph: Right"]],
      ],
      ["tab -", "paragraph: "],
    ],
  ]);
});

test("any name stays as it is", () => {
  const { nodes } = pageSchema;
  const line = nodes["paragraph"]!.create();
  const doc = docOf([
    nodes["tabs"]!.create(
      null,
      ['5 < 6 & "so"', "it's > that", "</tab>", "&quot;"].map((title) =>
        nodes["tab"]!.create({ title }, line),
      ),
    ),
  ]);
  expect(read(written(doc)).toJSON()).toEqual(doc.toJSON());
});

test("what an agent writes otherwise keeps its words", () => {
  // Without empty lines, with other quotes, and with an icon there is none by.
  expect(
    outline(read("<tabs>\n<tab icon='x' title='A  b'>\nIn it.\n</tab>\n</tabs>\nAfter")),
  ).toEqual(["doc", ["tabs", ["tab - A b", "paragraph: In it."]], "paragraph: After"]);
  // Words between two tabs go to the one before, and before the first they are one of their own.
  expect(
    outline(
      read(
        '<tabs>\nFirst\n<tab title="A">\na\n</tab>\nBetween\n<tab title="B">\nb\n</tab>\n</tabs>',
      ),
    ),
  ).toEqual([
    "doc",
    [
      "tabs",
      ["tab -", "paragraph: First"],
      ["tab - A", "paragraph: a", "paragraph: Between"],
      ["tab - B", "paragraph: b"],
    ],
  ]);
  // One by itself.
  expect(outline(read('<tab title="A">\n\na\n\n</tab>'))).toEqual([
    "doc",
    ["tabs", ["tab - A", "paragraph: a"]],
  ]);
  expect(read('<tabs>\n<tab title="Never ends">\n\nWords').textContent).toContain("Words");
});

test("where only lines can be, the names are lines too", () => {
  expect(outline(read('> <tabs>\n> <tab title="A">\n>\n> a\n>\n> </tab>\n> </tabs>'))).toEqual([
    "doc",
    ["blockquote", "paragraph: A", "paragraph: a"],
  ]);
});

test("a text says the names of its tabs", () => {
  const doc = read(`Top\n\n${tabs}`);
  const says = "Top\nDo\nKeep it short.\na\nb\nDon't\nLeft\nRight";
  expect(pageText(doc, () => "Link").trimEnd()).toBe(says);
  expect(glanceAt(doc, () => "Link").words).toBe(says);
});

test("written out for others, each tab is its name over what is in it", () => {
  const how = {
    link: () => ({ text: "Link", address: null }),
    attachment: () => null,
    view: () => [],
  };
  expect(markdownFile(writtenOut(read(tabs), how))).toBe(
    "**✅ Do**\n\nKeep it **short**.\n\n- a\n- b\n\n**Don't**\n\nLeft\n\nRight\n",
  );
});
