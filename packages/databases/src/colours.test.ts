// Which rule gives a row its colour. Today is Monday, 28 December 2026.

import type { Property, RowValues, ViewColour } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { colourIn, colourOfTotal, coloursOf, viewTrouble } from "./index.ts";

const today = "2026-12-28";
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const setup = {
  properties: [
    property("state", "status", {
      options: [
        { id: "open", position: 0, name: "Open", part: "todo", deleted: false },
        { id: "ready", position: 1, name: "Ready", part: "done", deleted: false },
        { id: "lost", position: 2, name: "Lost", part: "done", deleted: true },
      ],
    }),
    property("due", "date"),
    property("hours", "number"),
    property("needs", "pages"),
    property("words", "text"),
    property("gone", "checkbox", { deleted: true }),
  ],
};
const rules: ViewColour[] = [
  { property: "gone", test: "unticked", colour: "green" },
  { property: "state", test: "is", value: "lost", colour: "green" },
  { property: "state", test: "is", value: "done", colour: "faint" },
  { property: "due", test: "before-today", colour: "red" },
  { property: "hours", test: "more-than", value: 5, colour: "amber" },
];
const waits = (id: string) => id === "due";
const colourOf = (values: RowValues, colours = rules, more = {}) =>
  colourIn({ setup, view: { colours }, today, ...more })(values);

describe("the first rule that is true for a row", () => {
  test.each<[string, RowValues, string | null]>([
    ["none", {}, null],
    ["one of them", { hours: 6 }, "amber"],
    ["two, by their order", { hours: 6, due: "2026-12-27" }, "red"],
    ["a whole part of a Status", { state: "ready", due: "2026-12-27" }, "faint"],
    ["not one that only comes near", { hours: 5, due: today }, null],
  ])("%s", (_, values, colour) => {
    expect(colourOf(values)).toBe(colour);
  });

  test("by another order it is another one", () => {
    expect(colourOf({ hours: 6, due: "2026-12-27" }, rules.toReversed())).toBe("amber");
  });

  test("rules on what was deleted are skipped", () => {
    expect(coloursOf(setup, { colours: rules })).toEqual(rules.slice(2));
  });

  test("a rule that waits leaves open what the later ones would give", () => {
    expect(colourOf({ state: "ready" }, rules, { waits })).toBe("faint");
    expect(colourOf({ hours: 6 }, rules, { waits })).toBeNull();
  });

  test("a rule can ask for the Page the View stands in", () => {
    const linked: ViewColour[] = [{ property: "needs", test: "this-page", colour: "green" }];
    const page = { id: "plan", parentId: null };
    expect(colourOf({ needs: ["plan"] }, linked, { page })).toBe("green");
    expect(colourOf({ needs: ["other"] }, linked, { page })).toBeNull();
  });
});

test("a rule asks only what its Property can be asked, but one that stands may stay", () => {
  const was = { filters: [], sorts: [], colours: rules.slice(0, 1) };
  expect(viewTrouble(setup, was, { colours: rules })).toBeNull();
  expect(
    viewTrouble(setup, was, { colours: [{ property: "due", test: "ticked", colour: "red" }] }),
  ).toBe("That can't be asked of Due.");
  expect(
    viewTrouble(setup, was, { colours: [{ property: "hours", test: "exactly", colour: "red" }] }),
  ).toBe("Hours has to be compared with a number.");
});

describe("a total by itself has the colour of a rule about its Property", () => {
  const [, due, hours, , words] = setup.properties;
  const colours = [
    ...rules,
    { property: "due", test: "filled", colour: "green" },
    { property: "words", test: "contains", value: "late", colour: "red" },
  ] satisfies ViewColour[];
  const ofTotal = (total: Parameters<typeof colourOfTotal>[0]) =>
    colourOfTotal(total, { setup, view: { colours }, today });
  test.each([
    ["that holds", { property: hours!, total: "sum", value: 6 }, "amber"],
    ["none that doesn't", { property: hours!, total: "sum", value: 5 }, null],
    ["as a day", { property: due!, total: "earliest", value: "2026-12-01" }, "red"],
    ["the next one that holds", { property: due!, total: "latest", value: "2027-01-01" }, "green"],
    ["of a text", { property: words!, total: "values", value: ["Too late"] }, "red"],
    ["none for several texts", { property: words!, total: "values", value: ["Late", "x"] }, null],
    ["none for how many rows there are", { property: hours!, total: "filled", value: 9 }, null],
    ["none for the rows", { property: null, total: "count", value: 9 }, null],
    [
      "none for what failed",
      { property: hours!, total: "sum", failure: { error: "#REF!", why: "" }, row: null },
      null,
    ],
  ] satisfies [string, Parameters<typeof colourOfTotal>[0], string | null][])(
    "%s",
    (_, total, colour) => {
      expect(ofTotal(total)).toBe(colour);
    },
  );
});
