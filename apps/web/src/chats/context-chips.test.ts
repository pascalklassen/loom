import { expect, test } from "vitest";
import { chipLabel, contextMessage, type ContextChip } from "./context-chips.ts";

test("chips go first as mentions, one a line, then the person's words", () => {
  const chips: ContextChip[] = [
    { kind: "file", path: "src/app.ts" },
    { kind: "lines", path: "src/audio/fade.ts", start: 3, end: 7 },
    { kind: "lines", path: "README.md", start: 12, end: 12 },
    { kind: "diff", path: "src/app.ts", side: "staged" },
    { kind: "diff", path: "notes.txt", side: "unstaged" },
    { kind: "attached", name: "spec.pdf", path: "C:\\Users\\me\\Desktop\\spec.pdf" },
  ];
  expect(contextMessage(chips, "Why is this slow?")).toEqual({
    text: [
      "@src/app.ts",
      "@src/audio/fade.ts#L3-7",
      "@README.md#L12",
      "@src/app.ts (the staged changes)",
      "@notes.txt (the unstaged changes)",
      "@C:\\Users\\me\\Desktop\\spec.pdf",
      "",
      "Why is this slow?",
    ].join("\n"),
    images: [],
    files: [],
  });
});

test("a path with a space is quoted", () => {
  expect(contextMessage([{ kind: "file", path: "docs/my notes.md" }], "").text).toBe(
    '@"docs/my notes.md"',
  );
});

test("images are sent as images, not mentions", () => {
  const chips: ContextChip[] = [
    { kind: "image", path: "assets/logo.png" },
    { kind: "picture", name: "shot.png", mediaType: "image/png", data: "iVBORw0KGgo=" },
  ];
  expect(contextMessage(chips, "Compare these")).toEqual({
    text: "Compare these",
    images: [
      { name: "logo.png", path: "assets/logo.png" },
      { name: "shot.png", mediaType: "image/png", data: "iVBORw0KGgo=" },
    ],
    files: [],
  });
});

test("a file that goes with its content is no mention", () => {
  const seeds = { kind: "text", name: "seeds.csv", text: "kale,12" } as const;
  const chips: ContextChip[] = [{ kind: "content", file: seeds }];
  expect(contextMessage(chips, "What is left?")).toEqual({
    text: "What is left?",
    images: [],
    files: [seeds],
  });
  expect(chipLabel(chips[0]!)).toBe("seeds.csv");
});

test("a chip's label is its file's name, with what of it is meant", () => {
  expect(chipLabel({ kind: "file", path: "src/app.ts" })).toBe("app.ts");
  expect(chipLabel({ kind: "lines", path: "src/app.ts", start: 3, end: 7 })).toBe("app.ts:3–7");
  expect(chipLabel({ kind: "lines", path: "src/app.ts", start: 3, end: 3 })).toBe("app.ts:3");
  expect(chipLabel({ kind: "diff", path: "src/app.ts", side: "staged" })).toBe(
    "app.ts · staged changes",
  );
  expect(chipLabel({ kind: "attached", name: "spec.pdf", path: "/tmp/x/spec.pdf" })).toBe(
    "spec.pdf",
  );
});

const landing = "9a000000-0000-4000-8000-0000000000b1";
const notes = "9a000000-0000-4000-8000-0000000000b2";

test("a Mention keeps its place in the text, whatever comes before the words", () => {
  const words = "\n Compare Landing with Notes ";
  const mentions = [
    { pageId: landing, at: { from: 10, to: 17 } },
    { pageId: notes, at: { from: 23, to: 28 } },
  ];
  const { text, mentions: sent } = contextMessage(
    [{ kind: "file", path: "src/app.ts" }],
    words,
    mentions,
  );
  expect(text).toBe("@src/app.ts\n\nCompare Landing with Notes");
  expect(sent?.map(({ pageId, at }) => [pageId, text.slice(at?.from, at?.to)])).toEqual([
    [landing, "Landing"],
    [notes, "Notes"],
  ]);
});

test("a Page and words of it go beside the text, which stays the person's own", () => {
  const chips: ContextChip[] = [
    { kind: "page", id: landing, title: "Landing" },
    { kind: "words", pageId: landing, words: "The quay is on the east side." },
  ];
  expect(contextMessage(chips, "Is this true?")).toEqual({
    text: "Is this true?",
    images: [],
    files: [],
    mentions: [{ pageId: landing }],
    passages: [{ pageId: landing, words: "The quay is on the east side." }],
  });
  // Without a message there is nothing to send yet.
  expect(contextMessage(chips, "").text).toBe("");
  expect(chips.map(chipLabel)).toEqual(["Landing", "“The quay is on the east side.”"]);
  expect(
    chipLabel({ kind: "words", pageId: landing, words: `Quay\n${"east ".repeat(30)}` }),
  ).toMatch(/^“Quay east .{20,40}…”$/);
});
