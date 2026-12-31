import { expect, test } from "vitest";
import { charactersIn, wordsIn } from "./words-in.ts";

test("a word is what stands between spaces and says something", () => {
  expect(wordsIn("")).toBe(0);
  expect(wordsIn("  One, two\nthree\u00a0four ")).toBe(4);
  expect(wordsIn("Don't use state-of-the-art tools – or 3.5 & more")).toBe(7);
  expect(wordsIn("Bread—and butter")).toBe(3);
  expect(wordsIn("Übergrößenträger für 12 €")).toBe(3);
});

test("characters count spaces, but no ends of lines, and an emoji once", () => {
  expect(charactersIn("a b\nc")).toBe(4);
  expect(charactersIn("Hi 🌱")).toBe(4);
});
