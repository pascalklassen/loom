import { expect, test } from "vitest";
import { codeSpans } from "./code-spans.tsx";

test("words in backticks are code, the rest prose; a lone backtick stays as typed", () => {
  expect(codeSpans("loom has no branch `release` to start from")).toEqual([
    { code: false, text: "loom has no branch " },
    { code: true, text: "release" },
    { code: false, text: " to start from" },
  ]);
  expect(codeSpans("`gh auth login`")).toEqual([{ code: true, text: "gh auth login" }]);
  expect(codeSpans("no code here")).toEqual([{ code: false, text: "no code here" }]);
  expect(codeSpans("a ` alone")).toEqual([{ code: false, text: "a ` alone" }]);
});
