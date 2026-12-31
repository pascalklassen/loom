// Equations as Markdown, and words with a "$" in them that are none.

import type { JSONContent } from "@tiptap/core";
import { expect, test } from "vitest";
import { pageText, readPage } from "./format.ts";
import { docOf, pageMarkdown, readMarkdown } from "./markdown.ts";
import { wordsOfPart } from "./parts.ts";

const words = (text: string, ...marks: string[]): JSONContent => ({
  type: "text",
  text,
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
});
const equation = (tex: string, ...marks: string[]): JSONContent => ({
  type: "equation",
  attrs: { tex },
  ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }),
});
const block = (tex: string): JSONContent => ({ type: "equationBlock", attrs: { tex } });
const line = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });
const page = (...content: JSONContent[]) => readPage({ type: "doc", content });
const nameOf = () => "";
const written = (text: string) => docOf(readMarkdown(text)).toJSON() as JSONContent;

test.each<[string, JSONContent[]]>([
  [
    "So $x^2$, or $\\frac{a}{b}$.",
    [line(words("So "), equation("x^2"), words(", or "), equation("\\frac{a}{b}"), words("."))],
  ],
  ["$n$", [line(equation("n"))]],
  [
    "The $`n`$th of $`5 (US`$",
    [line(words("The "), equation("n"), words("th of "), equation("5 (US"))],
  ],
  ["a$`n`$$`m`$", [line(words("a"), equation("n"), equation("m"))]],
  [
    "**so $x$** and ==$y$==",
    [line(words("so ", "bold"), equation("x", "bold"), words(" and "), equation("y", "highlight"))],
  ],
  ["$$\n\\sum_{i=1}^n i\n$$", [block("\\sum_{i=1}^n i")]],
  ["$$\na\n\nb\n$$\n\nThen", [block("a\n\nb"), line(words("Then"))]],
  ["costs $5 and $10, or 5$ and 6$", [line(words("costs $5 and $10, or 5$ and 6$"))]],
  ["$5-$10, $20 and HK$", [line(words("$5-$10, $20 and HK$"))]],
  ["\\$x$ is a sign", [line(words("$x$ is a sign"))]],
  ["\\$$x$$", [line(words("$$x$$"))]],
  [
    "`$x$` and \\$`x`$",
    [line(words("$x$", "code"), words(" and $"), words("x", "code"), words("$"))],
  ],
])("%s is read as it was written", (text, content) => {
  const doc = page(...content);
  expect(pageMarkdown(doc, nameOf)).toBe(text);
  expect(written(text)).toEqual(doc.toJSON());
});

test("as others write them", () => {
  expect(written("See:\n$$E = mc^2$$\nwhere $m$ is\n\n- One\n  $$\n  a\n  $$")).toEqual(
    page(
      line(words("See:")),
      block("E = mc^2"),
      line(words("where "), equation("m"), words(" is")),
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [line(words("One")), block("a")] }],
      },
    ).toJSON(),
  );
  expect(written("so $$a$$ here")).toEqual(
    page(line(words("so "), equation("a"), words(" here"))).toJSON(),
  );
});

const cells = (...inside: JSONContent[]): JSONContent => ({
  type: "table",
  content: ["tableHeader", "tableCell"].map((type) => ({
    type: "tableRow",
    content: inside.map((each) => ({ type, content: [line(each)] })),
  })),
});

test("in a table a bar in one ends no cell", () => {
  const table = page(cells(equation("|x|"), equation("\\{x \\| y\\}")));
  expect(written(pageMarkdown(table, nameOf))).toEqual(
    page(cells(equation("|x|"), equation("\\{x \\Vert y\\}"))).toJSON(),
  );
});

test("a block of its own is one in a line where only lines can be", () => {
  expect(written("> $$\n> a\n> $$")).toEqual(
    page({ type: "blockquote", content: [line(equation("a"))] }).toJSON(),
  );
});

test("words count its TeX", () => {
  const doc = page(line(words("So "), equation("x^2")), block("a\nb"));
  expect(pageText(doc, nameOf)).toBe("So x^2\na\nb");
  expect(wordsOfPart(doc.child(1), nameOf)).toBe("a");
});

test('whatever stands around a "$", what is written is read as it was', () => {
  // A small generator of its own, so that a failure comes back.
  let seed = 7;
  const next = (below: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((seed / 2_147_483_648) * below);
  };
  const signs = ["$", "$", "$", "$$", "a", "x", "5", " ", "-", "\\", "`", ".", "é", "{", "|"];
  const some = () => Array.from({ length: 1 + next(6) }, () => signs[next(signs.length)]).join("");
  for (let run = 0; run < 4000; run += 1) {
    const content: JSONContent[] = [words("o")];
    for (let part = next(4); part >= 0; part -= 1) {
      const kind = next(4);
      if (kind === 0 && content.at(-1)!.type !== "equation") {
        content.push(equation(["x", "5 a", "n", "\\|x|", "a$b"][next(5)]!));
      } else if (kind === 1 && !content.at(-1)!.marks) {
        content.push(words(some().replaceAll(/[` ]/g, "c"), "code"));
      } else if (!content.at(-1)!.text || content.at(-1)!.marks) content.push(words(some()));
    }
    content.push(content.at(-1)!.marks || !content.at(-1)!.text ? words("o") : equation("x"));
    const doc = page(line(...content));
    const text = pageMarkdown(doc, nameOf);
    expect([text, written(text)]).toEqual([text, doc.toJSON()]);
  }
});

test("many of its signs that end nowhere are read at once", () => {
  const started = performance.now();
  readMarkdown(`${"$`a ".repeat(3000)}\n\n${"$a ".repeat(3000)}\n\n${"$$a ".repeat(3000)}`);
  expect(performance.now() - started).toBeLessThan(3000);
});
