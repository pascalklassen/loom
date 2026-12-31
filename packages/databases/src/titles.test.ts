// What a Template's title takes from a new row, as tables of a title and what comes of it.

import type { Property } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  blankFor,
  blanksIn,
  filledTitle,
  fillsIn,
  formulasAmong,
  monthBlankFor,
  titleParts,
  titleRetold,
  withGives,
  workedOut,
  type NamedDatabase,
} from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const boats: NamedDatabase = {
  id: "boats",
  name: "Boats",
  properties: [property("length", "number", { decimals: 1 })],
};
const trips: NamedDatabase = {
  id: "trips",
  name: "Trips",
  properties: [
    property("day", "date"),
    property("year", "number"),
    property("price", "number", { look: "euro" }),
    property("harbour", "choice", {
      options: [{ id: "h1", position: 0, name: "Kiel", deleted: false }],
    }),
    property("boat", "pages", { linksTo: "boats", single: true }),
    property("season", "formula", { formula: 'IF(MONTH({property:day})<7,"Spring","Autumn")' }),
    property("next", "formula", { formula: "{property:day}+1" }),
    property("broken", "formula", { formula: "{property:price}/0" }),
    property("sail", "button"),
    property("old", "text", { deleted: true }),
  ],
};
const homeOf = (own: NamedDatabase) => {
  const formulas = formulasAmong([boats, own]);
  return { id: own.id, setup: withGives(own, formulas), formulas };
};
const home = homeOf(trips);

const held = { day: "2026-07-31", year: 2026, price: 1200, harbour: "h1", boat: ["b1"] };
const titles = new Map([["b1", "Anna"]]);
const filled = (title: string, row: Record<string, unknown> = held) => {
  const worked = workedOut({
    ...trips,
    setup: trips,
    others: [boats],
    valuesOf: (id) => (id === "new" ? (row as typeof held) : { length: 9 }),
    pages: () => [
      { id: "new", title: "", parentId: "trips", ...untouched },
      { id: "b1", title: "Anna", parentId: "boats", ...untouched },
    ],
    momentAt,
    today: "2026-12-30",
  });
  return filledTitle(titleParts(title, home), {
    values: worked.valuesOf("new"),
    give: (formula) => worked.give(formula, "new"),
    titleOf: (id) => titles.get(id) ?? "",
  });
};

describe("a title takes from a new row", () => {
  test.each([
    ["Trip", "Trip"],
    ["{Day}", "31 Jul 2026"],
    ["Trip {day} to {HARBOUR}", "Trip 31 Jul 2026 to Kiel"],
    // A year has no comma, and money has its sign.
    ["{Year}, {Price}", "2026, €1,200.00"],
    ["{Season} {Year}", "Autumn 2026"],
    ["Back on {Next}", "Back on 1 Aug 2026"],
    ["With {Boat}", "With Anna"],
    ["{ Year }", "2026"],
    ['Rent {TEXT([Day],"mmmm yyyy")}', "Rent July 2026"],
    ['{TEXT([Day],"[$-de-DE]mmmm yyyy")}', "Juli 2026"],
    ["{[Boat].[Length]} m", "9 m"],
    ['{TEXT(TODAY(),"yyyy")}', "2026"],
    ['{[Harbour]&"}"}', "Kiel}"],
    [monthBlankFor({ name: "Day" }), "July 2026"],
    [blankFor({ name: "Year" }), "2026"],
  ])("%s: %s", (title, made) => {
    expect(filled(title)).toBe(made);
  });

  test("without a value it leaves nothing, not even its space", () => {
    expect(filled("Trip {Day} with {Boat}", {})).toBe("Trip with");
    expect(filled("{Next}{Broken}", {})).toBe("");
    expect(filled("Costs {Broken}")).toBe("Costs");
  });

  test.each([
    ["{Old} trip", "There's no Property called “Old”."],
    ["{Skipper}", "There's no Property called “Skipper”."],
    ["{Sail}", "A Button holds no value."],
    ["{Title}", "A title can't take itself."],
    ["{SUM(}", expect.any(String)],
  ])("%s stays as it is written, and is known to", (title, trouble) => {
    const blanks = blanksIn(title, home);
    expect(blanks.map((blank) => blank.trouble)).toEqual([trouble]);
    expect(blanks.some(fillsIn)).toBe(false);
    expect(filled(title)).toBe(title);
  });

  test.each(["{}", "{ }", "{1}", '{"a"}', "a } b {", "f(x) { return"])(
    "%s are only letters",
    (title) => {
      expect(blanksIn(title, home)).toEqual([]);
      expect(filled(title)).toBe(title);
    },
  );
});

test("a title goes on to say the names of today", () => {
  const renamed = homeOf({
    ...trips,
    properties: trips.properties.map((each) =>
      each.id === "day" ? { ...each, name: "Set out" } : each,
    ),
  });
  const retold = (title: string) => titleRetold(title, home, renamed);
  expect(retold("Trip {day} {Year}")).toBe("Trip {Set out} {Year}");
  expect(retold('{TEXT([Day],"yyyy")} {Skipper}')).toBe('{TEXT([Set out],"yyyy")} {Skipper}');
  expect(retold("{year }")).toBe("{year }");
});
