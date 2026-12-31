// Highlighted words as Markdown, and words with "=" in them that are none.

import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { readPage } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";

const words = (text: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text,
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
});
const line = (...content: JSONContent[]) =>
  readPage({ type: "doc", content: [{ type: "paragraph", content }] });
const link = (text: string): JSONContent => ({
  ...words(text),
  marks: [{ type: "link", attrs: { href: "https://example.com/" } }, { type: "highlight" }],
});

test.each<[string, JSONContent[]]>([
  ["Sow ==thin==, reap thick", [words("Sow "), words("thin", "highlight"), words(", reap thick")]],
  ["un==believ==able", [words("un"), words("believ", "highlight"), words("able")]],
  [
    "==Sow **thin**==, **reap**",
    [
      words("Sow ", "highlight"),
      words("thin", "highlight", "bold"),
      words(", "),
      words("reap", "bold"),
    ],
  ],
  ["[==the seeds==](https://example.com/)", [link("the seeds")]],
  ["a ===b== c", [words("a ="), words("b", "highlight"), words(" c")]],
  ["==\\=a\\=\\=b\\===", [words("=a==b=", "highlight")]],
  ["==1 \\* 2 \\\\==", [words("1 * 2 \\", "highlight")]],
  ["if a=\\=b and c=\\=d", [words("if a==b and c==d")]],
  ["a=\\=\\=b, a == b, == a == and === 1=1", [words("a===b, a == b, == a == and === 1=1")]],
  ["`a==b==c` and d=\\=", [words("a==b==c", "code"), words(" and d==")]],
])("%s is read as it was written", (text, content) => {
  const doc = line(...content);
  expect(pageMarkdown(doc, () => "")).toBe(text);
  expect(docOf(readMarkdown(text)).toJSON()).toEqual(doc.toJSON());
});

test.each([
  ["==See `a==b` there==", "highlight"],
  ["**See `a==b` there**", "bold"],
])("%s is one line, whose code has no other look", (text, look) => {
  expect(docOf(readMarkdown(text)).toJSON()).toEqual(
    line(words("See ", look), words("a==b", "code"), words(" there", look)).toJSON(),
  );
});

test("much code after a sign that ends nowhere is read at once", () => {
  const text = `==one ${"`a` ".repeat(2000)}`;
  const started = performance.now();
  expect(docOf(readMarkdown(text)).textContent).toMatch(/^==one a a/);
  expect(performance.now() - started).toBeLessThan(2000);
});

test("code with these signs stays as it is", () => {
  const text = "```\na==b==c\n```";
  expect(pageMarkdown(docOf(readMarkdown(text)), () => "")).toBe(text);
});
