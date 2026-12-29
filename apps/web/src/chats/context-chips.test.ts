import { expect, test } from "vitest";
import { chipLabel, contextMessage, type ContextChip } from "./context-chips.ts";

test("chips go first as mentions, one a line, then the person's words", () => {
  const chips: ContextChip[] = [
    { kind: "file", path: "src/app.ts" },
    { kind: "lines", path: "src/audio/fade.ts", start: 3, end: 7 },
    { kind: "lines", path: "README.md", start: 12, end: 12 },
    { kind: "diff", path: "src/app.ts", side: "staged" },
    { kind: "diff", path: "notes.txt", side: "unstaged" },
    { kind: "outside", name: "scans", path: "C:\\Users\\me\\Desktop\\scans" },
  ];
  expect(contextMessage(chips, "Why is this slow?")).toEqual({
    text: [
      "@src/app.ts",
      "@src/audio/fade.ts#L3-7",
      "@README.md#L12",
      "@src/app.ts (the staged changes)",
      "@notes.txt (the unstaged changes)",
      "@C:\\Users\\me\\Desktop\\scans",
      "",
      "Why is this slow?",
    ].join("\n"),
    images: [],
    attachments: [],
  });
});

test("a path with a space is quoted", () => {
  expect(contextMessage([{ kind: "file", path: "docs/my notes.md" }], "").text).toBe(
    '@"docs/my notes.md"',
  );
});

test("an image of the checkout is sent as an image, and a file of the person's by its id", () => {
  const id = "ab".repeat(32);
  const chips: ContextChip[] = [
    { kind: "image", path: "assets/logo.png" },
    { kind: "attachment", id, name: "shot.png", size: 1200, width: 40, height: 30 },
  ];
  expect(contextMessage(chips, "Compare these")).toEqual({
    text: "Compare these",
    images: [{ name: "logo.png", path: "assets/logo.png" }],
    attachments: [{ id, name: "shot.png" }],
  });
});

test("a chip's label is its file's name, with what of it is meant", () => {
  expect(chipLabel({ kind: "file", path: "src/app.ts" })).toBe("app.ts");
  expect(chipLabel({ kind: "lines", path: "src/app.ts", start: 3, end: 7 })).toBe("app.ts:3–7");
  expect(chipLabel({ kind: "lines", path: "src/app.ts", start: 3, end: 3 })).toBe("app.ts:3");
  expect(chipLabel({ kind: "diff", path: "src/app.ts", side: "staged" })).toBe(
    "app.ts · staged changes",
  );
  expect(chipLabel({ kind: "outside", name: "scans", path: "/tmp/x/scans" })).toBe("scans");
});
