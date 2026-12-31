// How wide columns are beside each other: always twelve parts, and two at least for each.

import { expect, test } from "vitest";
import {
  areWidths,
  ownWidths,
  widthsLike,
  widthsOf,
  withEdgeMoved,
  withWidth,
} from "./column-widths.ts";
import { pageSchema } from "./format.ts";

const { nodes } = pageSchema;
const columns = (count: number, widths: number[] | null) =>
  nodes["columns"]!.create(
    { widths },
    Array.from({ length: count }, () => nodes["column"]!.createAndFill()!),
  );

test("proportions become twelfths, and none is too narrow", () => {
  expect(widthsLike([8, 4])).toEqual([8, 4]);
  expect(widthsLike([8, 4, 6])).toEqual([5, 3, 4]);
  expect(widthsLike([1, 100])).toEqual([2, 10]);
  expect(widthsLike([5, 5, 5])).toBeNull();
  expect(widthsLike([Number.NaN, 1])).toBeNull();
});

test("widths that aren't for this many columns leave them equal", () => {
  expect(widthsOf(columns(2, [8, 4]))).toEqual([8, 4]);
  expect(widthsOf(columns(3, [8, 4]))).toEqual([4, 4, 4]);
  expect(ownWidths(columns(3, [8, 4]))).toBeNull();
});

test("a text keeps nothing else as widths", () => {
  expect([null, [8, 4], [2, 8, 2]].map(areWidths)).toEqual([true, true, true]);
  expect(["8 4", [11, 1], [6, 5], [6.5, 5.5]].map(areWidths)).toEqual([false, false, false, false]);
  expect(() => columns(2, [11, 1]).check()).toThrow("widths");
});

test("an edge moves between its two columns alone, and stops where one is at its fewest", () => {
  expect(withEdgeMoved([6, 6], 0, 9)).toEqual([9, 3]);
  expect(withEdgeMoved([4, 4, 4], 1, 5)).toEqual([4, 5, 3]);
  expect(withEdgeMoved([4, 4, 4], 0, 11)).toEqual([6, 2, 4]);
  expect(withEdgeMoved([6, 6], 0, -3)).toEqual([2, 10]);
});

test("a column is given a width, and the others share the rest as they did", () => {
  expect(withWidth([6, 6], 1, 4)).toEqual([8, 4]);
  expect(withWidth([4, 4, 4], 0, 6)).toEqual([6, 3, 3]);
  expect(withWidth([2, 4, 6], 0, 3)).toEqual([3, 4, 5]);
  expect(withWidth([4, 4, 4], 2, 8)).toEqual([2, 2, 8]);
});
