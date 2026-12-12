import { expect, test } from "vitest";
import { hunkHeader, hunksOf, hunkWords } from "./diff-hunks.ts";

test("the diff editor's line changes become hunks of line spans", () => {
  expect(
    hunksOf([
      // Line 2 changed.
      {
        originalStartLineNumber: 2,
        originalEndLineNumber: 2,
        modifiedStartLineNumber: 2,
        modifiedEndLineNumber: 2,
      },
      // Lines 5 and 6 added after line 4 of the original.
      {
        originalStartLineNumber: 4,
        originalEndLineNumber: 0,
        modifiedStartLineNumber: 5,
        modifiedEndLineNumber: 6,
      },
      // Lines 9 to 11 of the original removed, after line 8 of the modified.
      {
        originalStartLineNumber: 9,
        originalEndLineNumber: 11,
        modifiedStartLineNumber: 8,
        modifiedEndLineNumber: 0,
      },
    ]),
  ).toEqual([
    { original: { start: 2, end: 3 }, modified: { start: 2, end: 3 } },
    { original: { start: 5, end: 5 }, modified: { start: 5, end: 7 } },
    { original: { start: 9, end: 12 }, modified: { start: 9, end: 9 } },
  ]);
});

test("a hunk is named by the lines it leaves, or by the lines it removes", () => {
  const changed = { original: { start: 2, end: 3 }, modified: { start: 2, end: 3 } };
  const added = { original: { start: 5, end: 5 }, modified: { start: 5, end: 7 } };
  const removed = { original: { start: 9, end: 12 }, modified: { start: 9, end: 9 } };
  expect(hunkWords(changed)).toBe("line 2");
  expect(hunkWords(added)).toBe("lines 5 to 6");
  expect(hunkWords(removed)).toBe("lines 9 to 11 removed");
  expect(hunkHeader(changed)).toBe("@@ −2,1 +2,1 @@");
  expect(hunkHeader(added)).toBe("@@ −4,0 +5,2 @@");
  expect(hunkHeader(removed)).toBe("@@ −9,3 +8,0 @@");
});
