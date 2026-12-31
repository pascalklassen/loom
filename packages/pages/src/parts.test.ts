// The blocks that links lead to, followed through changes of the text around them.

import { Transform } from "@tiptap/pm/transform";
import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema } from "./format.ts";
import { findPart, followPart, wordsOfPart } from "./parts.ts";

const { nodes } = pageSchema;
const line = (words: string) =>
  nodes["paragraph"]!.create(null, words === "" ? null : pageSchema.text(words));
const heading = (words: string) => nodes["heading"]!.create({ level: 2 }, pageSchema.text(words));
const docOf = (...blocks: Node[]) => nodes["doc"]!.create(null, blocks);
const noName = () => "";

const doc = docOf(
  line("Water in May"),
  heading("Harvest"),
  line("In August"),
  line("Water in May"),
);
/** Where the heading is. */
const at = doc.child(0).nodeSize;
const part = { at, words: "Harvest" };
const size = doc.child(1).nodeSize;

const after = (change: (tr: Transform) => Transform) => {
  const tr = change(new Transform(doc));
  const now = followPart(tr.doc, part, tr.mapping, noName);
  return now && { ...now, is: tr.doc.nodeAt(now.at)!.type.name };
};

test("a block is found where it was, or by what it says, the nearest first", () => {
  expect(findPart(doc, part, noName)).toBe(at);
  expect(findPart(doc, { at: 0, words: "Harvest" }, noName)).toBe(at);
  const last = doc.content.size - doc.child(3).nodeSize;
  expect(findPart(doc, { at: last - 2, words: "Water in May" }, noName)).toBe(last);
  expect(findPart(doc, { at: 9000, words: "Winter" }, noName)).toBeNull();
  expect(findPart(doc, { at: 9000, words: "" }, noName)).toBeNull();
});

test("it says its first line, cut where that is long", () => {
  expect(wordsOfPart(docOf(line(""), line("  Two\t trays ")), noName)).toBe("Two trays");
  const long = wordsOfPart(line("Beans ".repeat(30)), noName);
  expect(long).toMatch(/^(?:Beans )+.*…$/);
  expect(long.length).toBeLessThanOrEqual(80);
  expect(wordsOfPart(line("🫘".repeat(60)), noName).isWellFormed()).toBe(true);
  expect(wordsOfPart(line(""), noName)).toBe("");
});

test("it follows what is done to it and around it", () => {
  const said = { at, words: "Harvest", is: "heading" };
  expect(after((tr) => tr.insert(0, line("New")))).toEqual({ ...said, at: at + 5 });
  // Right before it, and right behind it.
  expect(after((tr) => tr.insert(at, line("New")))).toEqual({ ...said, at: at + 5 });
  expect(after((tr) => tr.insert(at + size, line("New")))).toEqual(said);
  expect(after((tr) => tr.insert(at + size - 1, pageSchema.text(" notes")))).toEqual({
    ...said,
    words: "Harvest notes",
  });
  expect(after((tr) => tr.setNodeMarkup(at, nodes["paragraph"]!))).toEqual({
    ...said,
    is: "paragraph",
  });
  // Moved to the top.
  const block = doc.child(1);
  expect(after((tr) => tr.delete(at, at + size).insert(0, block))).toEqual({ ...said, at: 0 });
  // A line made before it, by Enter at its start.
  expect(after((tr) => tr.split(at + 1))).toEqual({ ...said, at: at + 2 });
  expect(after((tr) => tr.delete(at + 1, at + size - 1))).toEqual({ ...said, words: "" });
});

test("it is gone once it is deleted", () => {
  expect(after((tr) => tr.delete(at, at + size))).toBeNull();
  expect(after((tr) => tr.replaceWith(0, doc.content.size, line("Else")))).toBeNull();
});
