// The mistakes a person makes in a file written by hand: where, and in what words.

import { expect, test } from "vitest";
import { jsonProblem } from "./json-problem.ts";

test.each([
  ["a comma left out", '{\n  "a": 1\n  "b": 2\n}', 3, 'A comma is missing before `"b"`.'],
  ["one too many", '{\n  "a": 1,\n}', 3, "A comma is too many before `}`."],
  ["one too many in a list", "[1,]", 1, "A comma is too many before `]`."],
  ["a colon left out", '{ "a" 1 }', 1, "A colon is missing before `1`."],
  ["a value left out", '{\n  "a": ,\n}', 2, "A value is missing before `,`."],
  ["the last value left out", '{ "a": }', 1, "A value is missing before `}`."],
  [
    "a word without quotes",
    '{\n\n  "a": red }',
    3,
    "`red` isn't JSON. Names, words and colours go in double quotes.",
  ],
  [
    "a name without quotes",
    "{ page: 1 }",
    1,
    "`page` isn't JSON. Names, words and colours go in double quotes.",
  ],
  [
    "a quote left open",
    '{\r\n  "a": "#fff\r\n}',
    2,
    "This text lacks its closing quote, or holds a `\\` it can't.",
  ],
  ["a comment", '{\n  "a": 1 // mine\n}', 2, "A theme's file takes no comments."],
  ["a bracket never closed", '{\n  "a": {\n  }\n', 4, "The file ends too early. A `}` is missing."],
  ["the wrong bracket", '{ "a": 1 ]', 1, "`]` closes nothing here."],
  ["something after the end", '{ "a": [], "b": {} }\n}', 2, "Nothing can follow the last `}`."],
  ["nothing", "\n", 2, "The file is empty."],
  [
    "a number as nobody writes it",
    '{ "a": 04 }',
    1,
    "`04` isn't JSON. Names, words and colours go in double quotes.",
  ],
])("%s", (_what, text, line, message) => {
  expect(() => JSON.parse(text)).toThrow(SyntaxError);
  expect(jsonProblem(text)).toEqual({ line, message });
});

test("a file of nothing but brackets is read to its end", () => {
  expect(jsonProblem("[".repeat(60_000)).message).toBe(
    "The file ends too early. A `]` is missing.",
  );
});
