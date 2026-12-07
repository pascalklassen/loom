import { expect, test } from "vitest";
import { applyListDelta } from "./live-list.ts";

const a = { id: "a", n: 1 };
const b = { id: "b", n: 1 };

test("an upsert appends a new item and replaces a known one in place", () => {
  expect(applyListDelta([a], { type: "upsert", item: b })).toEqual([a, b]);
  expect(applyListDelta([a, b], { type: "upsert", item: { id: "a", n: 2 } })).toEqual([
    { id: "a", n: 2 },
    b,
  ]);
});

test("a remove drops the item, and removing an unknown id changes nothing", () => {
  expect(applyListDelta([a, b], { type: "remove", id: "a" })).toEqual([b]);
  expect(applyListDelta([a], { type: "remove", id: "zzz" })).toEqual([a]);
});
