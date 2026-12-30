// What a button for new rows asks for, and what the row gets of it.

import { titleColumn, type Property, type QuickValue } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { newRowAsks, newRowGiven, newRowLabel, newRowStart } from "./new-row-button.ts";
import { newView } from "./views.ts";

const today = "2026-12-30";
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type,
  deleted: false,
  ...more,
});
const options = ["Food", "Fuel"].map((name, position) => ({
  id: name.toLowerCase(),
  name,
  position,
  deleted: false,
}));
const amount = property("amount", "number");
const paid = property("paid", "date");
const kind = property("kind", "choice", { options });
const state = property("state", "status", {
  options: [
    { ...options[0]!, id: "open", name: "Open", part: "todo" },
    { ...options[1]!, id: "done", name: "Done", part: "done" },
  ],
});
const site = property("site", "web");
const all = [site, amount, paid, kind, state];
const setup = {
  properties: all,
  views: [newView({ name: "Table", shown: all.map(({ id }) => id) }, 0, "first")],
  titleName: "What for",
};
const asked = (asks: string[] | null, more = {}) =>
  newRowAsks({ ...setup, ...more }, { asks }).map(({ name }) => name);

test("it asks for what was picked, in that order, and else for the title and what Quick note asks for", () => {
  expect(asked(null)).toEqual(["What for", "amount", "paid", "kind"]);
  expect(asked(null, { quickEntry: ["kind"] })).toEqual(["What for", "kind"]);
  expect(asked(["amount", titleColumn])).toEqual(["amount", "What for"]);
  expect(asked([])).toEqual([]);
  // A web address can't be asked for, and what is deleted isn't.
  expect(asked(["site", "gone", "amount"])).toEqual(["amount"]);
  expect(asked(["amount"], { properties: [{ ...amount, deleted: true }] })).toEqual([]);
});

test("it says its own words, or which Database gets the row", () => {
  expect(newRowLabel({ label: " Add an expense " }, { title: "Expenses" })).toBe("Add an expense");
  expect(newRowLabel({ label: "" }, { title: "Expenses" })).toBe("New in Expenses");
  expect(newRowLabel({ label: "" }, { title: "" })).toBe("New in Untitled");
});

test("a field starts with what the Template holds, a Date else with today, a Status with the first", () => {
  const start = (of: Property, held = {}) => {
    const { words, option } = newRowStart(of, held, today);
    return option === undefined ? words : [words, option];
  };
  expect(start(amount)).toBe("");
  expect(start(amount, { amount: 12.5 })).toBe("12.5");
  expect(start(paid)).toBe(today);
  expect(start(paid, { paid: "2027-01-01" })).toBe("2027-01-01");
  expect(start(kind)).toBe("");
  expect(start(kind, { kind: "fuel" })).toEqual(["Fuel", "fuel"]);
  // One that was deleted since is none.
  expect(start(kind, { kind: "gone" })).toBe("");
  expect(start(state)).toEqual(["Open", "open"]);
});

const typed = (...values: [string, string, string?][]): Record<string, QuickValue> =>
  Object.fromEntries(
    values.map(([id, words, option]) => [
      id,
      { property: id, name: id, words, ...(option === undefined ? {} : { option }) },
    ]),
  );

describe("the row gets", () => {
  const asks = newRowAsks(setup, { asks: [titleColumn, "amount", "paid", "kind"] });
  const given = (values: Parameters<typeof typed>[number][], held = {}) =>
    newRowGiven(asks, typed(...values), held, today);

  test("what was typed and picked, and what stood there", () => {
    expect(
      given([
        ["title", " Bakery "],
        ["amount", "12,50"],
        ["kind", "Food", "food"],
      ]),
    ).toEqual({
      title: "Bakery",
      values: { amount: 12.5, paid: today, kind: "food" },
    });
  });
  test("nothing for what is left empty", () => {
    expect(given([])).toEqual({ title: "", values: { paid: today } });
  });
  test("none for what was emptied, whatever the Template holds", () => {
    expect(
      given(
        [
          ["kind", ""],
          ["paid", ""],
        ],
        { kind: "food", amount: 3 },
      ),
    ).toEqual({
      title: "",
      values: { kind: null, paid: null, amount: 3 },
    });
  });
});
