// What was typed before a new format goes into a Page that has it by now. (The rest
// is tested over the wire: apps/server/src/pages/unsent-wire.test.ts.)

import { expect, test } from "vitest";
import { pageText, readPage, type PageDoc, type PageMigration } from "./format.ts";
import type { NameOf } from "./links.ts";
import { stepsOnto, wordsToCopy } from "./unsent.ts";

const docOf = (...lines: string[]): PageDoc => ({
  type: "doc",
  content: lines.map((text) => ({
    type: "paragraph",
    ...(text ? { content: [{ type: "text", text }] } : {}),
  })),
});

const nameOf: NameOf = (to) => ("id" in to && to.id === beans ? "Beans" : "Deleted Page");
const beans = "9a000000-0000-4000-8000-000000000001";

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
  expect(pageText(doc, nameOf)).toBe("Top\nBuy: Bread, fresh milk\nTen Eggs\nSalt");
  expect(wordsToCopy({ text: typed }, nameOf)).toBe("Bread, fresh milk\nEggs\nSalt");
});

test("a link to a Page is copied as the name it shows, also from a text no build here can read", () => {
  const link = { type: "pageLink", attrs: { id: beans } };
  const content = [{ type: "text", text: "See " }, link];
  const after = (...more: object[]): PageDoc => ({
    type: "doc",
    content: [...docOf("Beds").content!, { type: "paragraph", content }, ...more],
  });
  const linked = { type: "paragraph", content: [link] };
  const typed = {
    version: 1,
    before: docOf("Beds"),
    steps: [
      {
        stepType: "replace",
        from: 6,
        to: 6,
        slice: { content: [{ type: "paragraph", content }, linked] },
      },
    ],
    after: after(linked),
  };
  expect(wordsToCopy({ text: typed }, nameOf)).toBe("See Beans\nBeans");
  const unheardOf = { ...typed, after: after(linked, { type: "unheard-of" }) };
  expect(wordsToCopy({ text: unheardOf }, nameOf)).toBe("Beds\nSee Beans\nBeans");
});
