import { expect, test } from "vitest";
import { fromBlock } from "./messages.ts";

test("what a block says is read by its schema, and nothing else of it is kept", () => {
  expect(fromBlock.parse({ type: "height", height: 120, more: "x" })).toEqual({
    type: "height",
    height: 120,
  });
  expect(fromBlock.safeParse({ type: "height", height: Number.NaN }).success).toBe(false);
  expect(fromBlock.safeParse({ type: "open", url: "https://example.com" }).success).toBe(false);
});

test("trouble in words without end is cut", () => {
  const { words } = fromBlock.parse({ type: "trouble", words: "x".repeat(50_000) }) as {
    words: string;
  };
  expect(words).toHaveLength(2000);
});

test("a block hands on only a few of Loom's keys", () => {
  const key = { type: "key", ctrlKey: true, metaKey: false, shiftKey: false };
  expect(fromBlock.safeParse({ ...key, key: "k" }).success).toBe(true);
  expect(fromBlock.safeParse({ ...key, key: "Delete" }).success).toBe(false);
});
