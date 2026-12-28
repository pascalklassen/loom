import { expect, test } from "vitest";
import { codeSpans } from "./code-spans.tsx";

test("words in backticks are code, the rest prose; a lone backtick stays as typed", () => {
  expect(codeSpans("loom has no branch `release` to start from")).toEqual([
    { kind: "prose", text: "loom has no branch " },
    { kind: "code", text: "release" },
    { kind: "prose", text: " to start from" },
  ]);
  expect(codeSpans("`gh auth login`")).toEqual([{ kind: "code", text: "gh auth login" }]);
  expect(codeSpans("no code here")).toEqual([{ kind: "prose", text: "no code here" }]);
  expect(codeSpans("a ` alone")).toEqual([{ kind: "prose", text: "a ` alone" }]);
});

test("a web address is a link, without the punctuation around it", () => {
  expect(codeSpans("Install it (https://claude.com/claude-code), then `restart`.")).toEqual([
    { kind: "prose", text: "Install it (" },
    { kind: "link", text: "https://claude.com/claude-code" },
    { kind: "prose", text: "), then " },
    { kind: "code", text: "restart" },
    { kind: "prose", text: "." },
  ]);
  expect(codeSpans("See https://cli.github.com.")).toEqual([
    { kind: "prose", text: "See " },
    { kind: "link", text: "https://cli.github.com" },
    { kind: "prose", text: "." },
  ]);
});
