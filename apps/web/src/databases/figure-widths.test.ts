import { expect, test } from "vitest";
import { halvesOf, spansOf, widthsOfFigures } from "./figure-widths.ts";

test("figures stand as wide as it was said", () => {
  expect(spansOf([6, 3, 3])).toEqual([6, 3, 3]);
  expect(spansOf([6, 6, 4, 4, 4])).toEqual([6, 6, 4, 4, 4]);
});

test("a row that isn't full is filled by those in it", () => {
  expect(spansOf([6, 3])).toEqual([8, 4]);
  expect(spansOf([6, 3, 3, 4])).toEqual([6, 3, 3, 12]);
  expect(spansOf([5, 5, 5])).toEqual([6, 6, 12]);
  expect(spansOf([])).toEqual([]);
});

test("where there is less room, no more than two stand side by side", () => {
  expect(halvesOf([6, 3, 3])).toEqual([6, 6, 12]);
  expect(halvesOf([8, 4, 4])).toEqual([12, 6, 6]);
});

const widthOf = (name: string) => (name === "Free" ? 6 : undefined);

test("one without a width of its own is a quarter wide, once another has one", () => {
  expect(widthsOfFigures(["Free", "Left", "Next"], widthOf)).toEqual([6, 3, 3]);
  expect(widthsOfFigures(["Left", "Next"], widthOf)).toBeNull();
});
