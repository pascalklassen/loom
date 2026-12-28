import { expect, test } from "vitest";
import { movedCaret } from "./title-caret.ts";

const plain = (words: string) => words.replace("|", "");

// `|` is the caret.
test.for([
  ["Plan| for May", "The plan| for May", "words before it push it on"],
  ["Plan| for May", "Plan| for June", "words behind it leave it"],
  ["Old plan| for May", "plan| for May", "words taken away before it draw it back"],
  ["Garden plan|", "|", "a title taken away leaves it at the start"],
  ["|", "|Garden", "an empty title filled leaves it at the start"],
  ["|Garden", "|My Garden", "a caret at the start stays there"],
])("%s becomes %s: %s", ([before, after]) => {
  expect(movedCaret(plain(before!), plain(after!), before!.indexOf("|"))).toBe(after!.indexOf("|"));
});
