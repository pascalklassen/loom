// A button for new rows in a text as whoever changes it meets it: each setting is changed
// and taken back by itself, and what isn't such a button is refused.

import { newRowSettings, titleColumn, type NewRowSettings } from "@loom/contract";
import type { Node } from "@tiptap/pm/model";
import { expect, test } from "vitest";
import { pageSchema, readPage } from "./format.ts";
import { newRowsIn, type NewRowAttrs } from "./new-row-block.ts";
import { stepsBetween } from "./steps-between.ts";
import { takenBack } from "./taken-back.ts";

const id = (letter: string) => `${letter.repeat(8)}-0000-4000-8000-000000000000`;
const [expenses, trips, amount] = ["a", "b", "c"].map(id) as [string, string, string];

const button = (settings: Partial<NewRowSettings> = {}, database = expenses): NewRowAttrs => ({
  database,
  ...newRowSettings.parse(settings),
});
const page = (is: NewRowAttrs): Node =>
  pageSchema.node("doc", null, [
    pageSchema.node("paragraph", null, pageSchema.text("Plan")),
    pageSchema.node("newRow", is),
  ]);
const applied = (doc: Node, steps: ReturnType<typeof stepsBetween>) =>
  steps.reduce((now, step) => step.apply(now).doc!, doc);

test("another setting is a step of its own, and another Database another button", () => {
  const before = page(button());
  const labeled = stepsBetween(before, page(button({ label: "Spent" })));
  const asking = page(button({ asks: [amount, titleColumn] }));
  expect(newRowsIn(applied(asking, labeled))).toEqual([
    button({ label: "Spent", asks: [amount, titleColumn] }),
  ]);
  const elsewhere = page(button({}, trips));
  expect(applied(before, stepsBetween(before, elsewhere)).eq(elsewhere)).toBe(true);
});

test("Undo puts back each setting that nobody has set again, and names the button otherwise", () => {
  const undo = (now: NewRowAttrs) => {
    const runs = [
      { ours: true, after: page(button({ label: "Spent", asks: [amount] })) },
      { ours: false, after: page(now) },
    ];
    const { steps, left } = takenBack(page(button()), runs, () => "Expenses");
    return { is: newRowsIn(applied(page(now), steps)), left };
  };
  expect(undo(button({ label: "Spent", asks: [amount], template: trips }))).toEqual({
    is: [button({ template: trips })],
    left: [],
  });
  expect(undo(button({ label: "Paid", asks: [amount] }))).toEqual({
    is: [button({ label: "Paid" })],
    left: ["the button for new rows in Expenses"],
  });
});

const withA = (attrs: object) => () =>
  readPage({ type: "doc", content: [{ type: "newRow", attrs: { ...button(), ...attrs } }] });

test("one that isn't such a button is refused, whoever writes it", () => {
  expect(withA({})).not.toThrow();
  expect(withA({ database: "Expenses" })).toThrow(/Database/);
  expect(withA({ database: undefined })).toThrow(/database/i);
  expect(withA({ label: "a".repeat(81) })).toThrow(/label/);
  expect(withA({ asks: "Amount" })).toThrow(/asks/);
  expect(withA({ template: 3 })).toThrow(/template/);
});
