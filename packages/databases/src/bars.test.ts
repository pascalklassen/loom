import { expect, test } from "vitest";
import { barOf, usualBar } from "./bars.ts";

const progress = { type: "number", bar: 40 } as const;

test("a bar is as full as the number, and never more than full or less than empty", () => {
  expect([0, 10, 40, 55, -5].map((value) => barOf(progress, value))).toEqual([0, 0.25, 1, 1, 0]);
});

test("there is no bar without a number, or where none is asked for", () => {
  expect(barOf(progress, null)).toBeNull();
  expect(barOf({ type: "number" }, 10)).toBeNull();
  expect(barOf({ type: "formula", bar: 40, gives: "text" }, "10")).toBeNull();
  expect(barOf({ type: "formula", bar: 40, gives: "number" }, 10)).toBe(0.25);
});

test("a percentage is full at 100%", () => {
  expect(barOf({ type: "number", bar: usualBar({ look: "percent" }) }, 0.3)).toBe(0.3);
  expect(usualBar({ look: "euro" })).toBe(100);
});
