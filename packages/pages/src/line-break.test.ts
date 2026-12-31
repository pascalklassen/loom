// A second line in the same block, as Markdown: written the same way in every block, and
// read however an agent writes one.

import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { pageText, readPage } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { markdownFile, writtenOut } from "./written-out.ts";

const lines = (...texts: string[]): JSONContent[] =>
  texts.flatMap((text, index) => [
    ...(index > 0 ? [{ type: "hardBreak" }] : []),
    ...(text ? [{ type: "text", text }] : []),
  ]);
const paragraph = (...texts: string[]): JSONContent => ({
  type: "paragraph",
  content: lines(...texts),
});
const table = (...content: JSONContent[]) => ({
  type: "table",
  content: [{ type: "tableRow", content: [{ type: "tableHeader", content }] }],
});
const page = (...content: JSONContent[]) => readPage({ type: "doc", content });
const written = (block: JSONContent): string => pageMarkdown(page(block), () => "Link");

test("each kind of block is read as it was written", () => {
  const item = (type: string, attrs = {}) => ({
    type,
    attrs,
    content: [paragraph("One", "- two")],
  });
  const blocks: [JSONContent, string][] = [
    [paragraph("One", "# two", "", "=== ", ""), "One<br># two<br><br>=== <br>"],
    [paragraph("", ""), "<br>"],
    [{ type: "heading", attrs: { level: 2 }, content: lines("One", "two") }, "## One<br>two"],
    [{ type: "bulletList", content: [item("listItem")] }, "- One<br>- two"],
    [{ type: "orderedList", content: [item("listItem")] }, "1. One<br>- two"],
    [{ type: "taskList", content: [item("taskItem", { checked: true })] }, "- [x] One<br>- two"],
    [{ type: "blockquote", content: [paragraph("One", "two")] }, "> One<br>two"],
    [table(paragraph("One", "two"), paragraph("three")), "| One<br/>two<br>three |\n| --- |"],
    [
      {
        type: "fold",
        content: [{ type: "foldTitle", content: lines("One", "two") }, paragraph("")],
      },
      "<details>\n<summary>One<br>two</summary>\n\n&nbsp;\n\n</details>",
    ],
  ];
  for (const [block, text] of blocks) {
    expect(written(block)).toBe(text);
    expect(docOf(readMarkdown(text)).toJSON()).toEqual(page(block).toJSON());
  }
});

test("Markdown's own line breaks are read too, and a line that only goes on is none", () => {
  const two = page(paragraph("One", "two")).toJSON();
  for (const text of ["One\\\ntwo", "One  \ntwo", "One<BR />two"]) {
    expect(docOf(readMarkdown(text)).toJSON()).toEqual(two);
  }
  expect(docOf(readMarkdown("One\ntwo")).toJSON()).toEqual(page(paragraph("One two")).toJSON());
  expect(docOf(readMarkdown("`One<br>two`")).textContent).toBe("One<br>two");
});

test("its lines are apart where only the words count, and in an export", () => {
  const doc = page(paragraph("One", "two"), {
    type: "fold",
    content: [{ type: "foldTitle", content: lines("Three", "four") }, paragraph("five")],
  });
  expect(pageText(doc, () => "")).toBe("One\ntwo\nThree\nfour\nfive");
  const how = {
    link: () => ({ text: "", address: null }),
    attachment: () => null,
    view: () => [],
  };
  expect(markdownFile(writtenOut(doc, how))).toBe(
    "One<br>two\n\n<details>\n<summary>Three<br>four</summary>\n\nfive\n\n</details>\n",
  );
});
