// What was typed before a new format goes into a Page that has it by now. (The rest
// is tested over the wire: apps/server/src/pages/unsent-wire.test.ts.)

import { expect, test } from "vitest";
import { pageText, readPage, type PageDoc, type PageMigration } from "./format.ts";
import { stepsOnto, wordsToCopy } from "./unsent.ts";

const docOf = (...lines: string[]): PageDoc => ({
  type: "doc",
  content: lines.map((text) => ({
    type: "paragraph",
    ...(text ? { content: [{ type: "text", text }] } : {}),
  })),
});

/** Say format 2 has a line on top of every text. */
const addTop: PageMigration = (doc) => ({
  ...doc,
  content: [...docOf("Top").content!, ...(doc.content ?? [])],
});

test("typed in an older format, beside what others wrote before and after the new one", () => {
  const typed = {
    version: 4,
    before: docOf("Bread, milk", "Eggs"),
    // Steps of that format, which this one can't read.
    steps: [{ stepType: "unheard-of" }],
    after: docOf("Bread, fresh milk", "Eggs", "Salt"),
  };
  const now = readPage(docOf("Top", "Buy: Bread, milk", "Ten Eggs"));
  const steps = stepsOnto(now, typed, null, 1, [addTop]);
  const doc = steps.reduce((each, step) => step.apply(each).doc!, now);
  expect(pageText(doc)).toBe("Top\nBuy: Bread, fresh milk\nTen Eggs\nSalt");
  expect(wordsToCopy({ text: typed })).toBe("Bread, fresh milk\nEggs\nSalt");
});
