// Words with a look of their Page's as Markdown: a tag in a line, and what is none stays words.

import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { readPage } from "./format.ts";
import { looksIn } from "./looking-words.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { markdownFile, writtenOut, type WrittenOut } from "./written-out.ts";

const words = (text: string, look?: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text,
  ...(look || marks.length > 0
    ? {
        marks: [
          ...(look ? [{ type: "looking", attrs: { look } }] : []),
          ...marks.map((type) => ({ type })),
        ],
      }
    : {}),
});
const line = (...content: JSONContent[]) =>
  readPage({ type: "doc", content: [{ type: "paragraph", content }] });

test.each<[string, JSONContent[]]>([
  [
    'Free: <words look="Most important">2.400 €</words> this month',
    [words("Free: "), words("2.400 €", "Most important"), words(" this month")],
  ],
  // At the start of a line too, where a tag for blocks would be one.
  ['<words look="Key">Now</words>, not later', [words("Now", "Key"), words(", not later")]],
  [
    '<words look="5 &lt; 6 &amp; &quot;so&quot;">a **b**</words>',
    [words("a ", '5 < 6 & "so"'), words("b", '5 < 6 & "so"', "bold")],
  ],
])("%s is read as it was written", (text, content) => {
  const doc = line(...content);
  expect(pageMarkdown(doc, () => "")).toBe(text);
  expect(docOf(readMarkdown(text)).toJSON()).toEqual(doc.toJSON());
});

test.each([
  "<words>no look</words>",
  '<words look="">none</words>',
  '<words look="Key">without an end',
  '`<words look="Key">code</words>`',
])("%s gives no words a look", (text) => {
  const doc = docOf(readMarkdown(text));
  expect([...looksIn(doc)]).toEqual([]);
  expect(doc.textContent).toMatch(/no look|none|without an end|code/);
});

test("a look of words stands in a heading, a list and a box, and is found there", () => {
  const text =
    '# <words look="A">One</words>\n\n- <words look="B">two</words>\n\n<styled look="C">\n\n<words look="D">three</words>\n\n</styled>';
  const doc = docOf(readMarkdown(text));
  expect([...looksIn(doc)]).toEqual(["A", "B", "C", "D"]);
  expect(pageMarkdown(doc, () => "")).toBe(text);
});

test("an export has the words without their look", () => {
  const doc = line(words("Free: "), words("2.400", "Key", "bold"), words(" see", "Key"));
  expect(markdownFile(writtenOut(doc, {} as WrittenOut))).toBe("Free: **2.400** see\n");
});
