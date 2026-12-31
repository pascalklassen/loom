import { expect, test } from "vitest";
import { readPage, type PageDoc } from "./format.ts";
import { openingOf } from "./opening.ts";

const line = (text: string) => ({
  type: "paragraph",
  ...(text ? { content: [{ type: "text", text }] } : {}),
});
const begins = (...content: object[]) => {
  const { doc, goesOn } = openingOf(readPage({ type: "doc", content } as PageDoc));
  doc?.check();
  return { blocks: doc?.children.map((block) => block.textContent) ?? null, goesOn };
};

test("a short text is all there, and one without words is none", () => {
  expect(begins(line("Mend it"), line("Today"))).toEqual({
    blocks: ["Mend it", "Today"],
    goesOn: false,
  });
  expect(begins(line(""), line(""))).toEqual({ blocks: null, goesOn: false });
  expect(begins({ type: "paragraph", content: [{ type: "hardBreak" }] }).blocks).toBeNull();
  expect(begins({ type: "horizontalRule" }).blocks).toEqual([""]);
});

test("a long text ends after a whole word, and goes on", () => {
  const { blocks, goesOn } = begins(line("fence ".repeat(500)), line("Later"));
  expect(goesOn).toBe(true);
  expect(blocks).toHaveLength(1);
  expect(blocks![0]).toMatch(/fence$/);
  expect(blocks![0]!.length).toBeLessThan(701);
});

test("a long list ends after some of its lines", () => {
  const item = { type: "listItem", content: [line("One of many")] };
  const { blocks, goesOn } = begins({
    type: "bulletList",
    content: Array.from({ length: 200 }, () => item),
  });
  expect(goesOn).toBe(true);
  expect(blocks![0]!.match(/One/g)!.length).toBeGreaterThan(5);
  expect(blocks![0]!.match(/One/g)!.length).toBeLessThan(30);
});

test("a View in it is left out, and says that there is more", () => {
  const view = {
    type: "view",
    attrs: { database: "9a000000-0000-4000-8000-0000000000aa", shown: [] },
  };
  expect(begins(line("Before"), view, line("After"))).toEqual({
    blocks: ["Before", "After"],
    goesOn: true,
  });
});
