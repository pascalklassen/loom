// The rules of a Database's values, as tables of input and answer. Today is
// Monday, 28 December 2026, as in the prototype.

import { titleColumn, type Property, type PropertyType, type StoredValue } from "@loom/contract";
import {
  firstLanguage,
  formats,
  languages,
  speak,
  writeLike,
  writingLike,
  type Formats,
} from "@loom/language";
import { afterEach, describe, expect, test } from "vitest";
import {
  addDays,
  dayInWords,
  fits,
  fittingValue,
  freeName,
  isTitleNamed,
  longDay,
  nameTrouble,
  newSetup,
  propertiesOf,
  readDay,
  readTyped,
  readValue,
  shownIn,
  valueInWords,
  valueToEdit,
  type Condition,
} from "./index.ts";

const today = "2026-12-28";
afterEach(() => writeLike(null));
const property = (type: PropertyType) => ({ type });

describe("a day is read", () => {
  test.each([
    ["2027-01-05", "2027-01-05"],
    ["2027-1-5", "2027-01-05"],
    // The next such day, today included.
    ["5 Jan", "2027-01-05"],
    ["28 Dec", "2026-12-28"],
    ["27 Dec", "2027-12-27"],
    ["31 december", "2026-12-31"],
    ["5. Jan", "2027-01-05"],
    ["5th January", "2027-01-05"],
    ["1 Sept", "2027-09-01"],
    ["Jan 5", "2027-01-05"],
    ["January 5, 2030", "2030-01-05"],
    ["  5   jan   2020 ", "2020-01-05"],
    ["29 Feb", "2028-02-29"],
    // The day comes first.
    ["5/1", "2027-01-05"],
    ["5.1.", "2027-01-05"],
    ["5.1.2025", "2025-01-05"],
    ["today", "2026-12-28"],
    ["Tomorrow", "2026-12-29"],
    ["yesterday", "2026-12-27"],
  ])("%s", (words, day) => expect(readDay(words, today)).toBe(day));

  test.each([
    "31 Feb",
    "29 Feb 2027",
    "5 Foo",
    "5 junk",
    "2027-13-01",
    "0/1",
    "32/1",
    "5",
    "Jan",
    "soon",
    "5 Jan 27",
  ])("not from %s", (words) => expect(readDay(words, today)).toBeNull());
});

describe("a day is shown", () => {
  test.each([
    ["2026-12-28", "Today"],
    ["2026-12-29", "Tomorrow"],
    ["2026-12-27", "Yesterday"],
    ["2026-12-30", "Wednesday"],
    ["2027-01-03", "Sunday"],
    ["2027-01-04", "4 Jan 2027"],
    ["2026-12-26", "26 Dec"],
    ["2026-09-01", "1 Sept"],
    ["1969-07-20", "20 Jul 1969"],
  ])("%s as %s", (day, words) => expect(dayInWords(day, today)).toBe(words));

  test("as in the US, where the person has it so", () => {
    writeLike("en-US");
    const said = ["2026-12-28", "2026-12-30", "2026-12-26", "2027-01-05"];
    expect(said.map((day) => dayInWords(day, today))).toEqual([
      "Today",
      "Wednesday",
      "Dec 26",
      "Jan 5, 2027",
    ]);
    expect(longDay("2026-12-28")).toBe("Monday, December 28, 2026");
  });

  test("whole where today is no help", () => {
    expect(dayInWords("2026-12-28")).toBe("28 Dec 2026");
    expect(longDay("2026-12-28")).toBe("Monday, 28 December 2026");
    expect(longDay("1969-07-20")).toBe("Sunday, 20 July 1969");
  });

  test("a week from it", () => {
    expect(addDays(today, 7)).toBe("2027-01-04");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
});

type Shown = Pick<Property, "look" | "decimals">;
type Way = Formats | null;
test.each<[Way, Shown, number, string, string, string]>([
  [null, {}, 0.1, "0.1", "0.1", "0.1"],
  [null, { decimals: 0 }, 1234.5, "1,235", "1,234.5", "1234.5"],
  [null, { decimals: 2 }, 6.5, "6.50", "6.5", "6.5"],
  [null, { look: "percent" }, 0.07, "7%", "7%", "7%"],
  [null, { look: "percent" }, 0.12345, "12.345%", "12.345%", "12.345%"],
  [null, { look: "percent", decimals: 1 }, 0.12345, "12.3%", "12.345%", "12.345%"],
  ["de-DE", { look: "euro" }, 6.5, "6,50\u00a0€", "6,50\u00a0€", "6,5"],
  ["de-DE", { look: "euro" }, 0.125, "0,125\u00a0€", "0,125\u00a0€", "0,125"],
  ["de-DE", { look: "euro" }, 1.125, "1,125\u00a0€", "1,125\u00a0€", "1,125"],
  ["de-DE", { look: "euro", decimals: 0 }, -1200, "-1.200\u00a0€", "-1.200,00\u00a0€", "-1200"],
  [
    "de-DE",
    { look: "euro" },
    1e21,
    "1.000.000.000.000.000.000.000,00\u00a0€",
    "1.000.000.000.000.000.000.000,00\u00a0€",
    "1e+21",
  ],
  [null, { look: "dollar", decimals: 0 }, -1200, "-$1,200", "-$1,200.00", "-1200"],
  [null, { look: "euro" }, 1234.5, "€1,234.50", "€1,234.50", "1234.5"],
  ["en-US", { look: "euro" }, 1234.5, "€1,234.50", "€1,234.50", "1234.5"],
  ["de-DE", {}, 1234.5, "1.234,5", "1.234,5", "1234,5"],
  ["de-DE", { decimals: 3 }, 1.234, "1,234", "1,234", "1,234"],
  ["de-DE", { look: "dollar" }, 9.5, "9,50\u00a0$", "9,50\u00a0$", "9,5"],
  ["de-DE", { look: "percent" }, 0.125, "12,5\u00a0%", "12,5\u00a0%", "12,5%"],
  [null, { look: "pound", decimals: 2 }, 9, "£9.00", "£9.00", "9"],
])(
  "written like %s, a Number set to %j shows %d as %s, whole %s, and is changed from %s",
  (way, set, value, ...words) => {
    writeLike(way);
    const number = { type: "number", ...set } as const;
    const [shown, whole, edited] = words;
    expect(valueInWords(number, value)).toBe(shown);
    expect(valueInWords(number, value, { whole: true })).toBe(whole);
    expect(valueToEdit(number, value)).toBe(edited);
    // Each of them is read as the number again, and so is what an agent is given.
    for (const each of [whole, edited]) expect(readTyped(number, each, today)).toEqual({ value });
    expect(readValue({ type: "number" }, String(value), today)).toEqual({ value });
  },
);

test("a Percent takes a plain number as one of a hundred", () => {
  expect(readValue({ type: "number", look: "percent" }, "15", today)).toEqual({ value: 0.15 });
  expect(readValue({ type: "number" }, "15", today)).toEqual({ value: 15 });
});

test.each([
  ["12,50", 12.5, 12.5],
  ["12.50", 12.5, 12.5],
  ["1.200", 1200, 1.2],
  ["1,200", 1.2, 1200],
  ["1.234,50", 1234.5, 1234.5],
  ["1,234.50", 1234.5, 1234.5],
  ["1.200 €", 1200, 1200],
  ["-3", -3, -3],
  ["12,5 %", 0.125, 0.125],
])("a person who types %s means %d in Germany and %d in the US", (words, german, us) => {
  const typed = () => readTyped({ type: "number" }, words, today);
  expect(writingLike("de-DE", typed)).toEqual({ value: german });
  expect(writingLike("en-US", typed)).toEqual({ value: us });
  // An agent writes as in the US, whatever the person has.
  expect(writingLike("de-DE", () => readValue({ type: "number" }, words, today))).toEqual({
    value: us,
  });
});

test.each([
  ["5/1", "2027-01-05", "2027-05-01"],
  ["5/1/2028", "2028-01-05", "2028-05-01"],
  ["13/1", "2027-01-13", null],
  // Whoever writes points puts the day first.
  ["5.1.", "2027-01-05", "2027-01-05"],
  ["5. März", "2027-03-05", "2027-03-05"],
  ["5. Mai 2027", "2027-05-05", "2027-05-05"],
  ["1. Okt.", "2027-10-01", "2027-10-01"],
  ["Morgen", "2026-12-29", "2026-12-29"],
])("%s is %s in Germany and %s in the US", (words, german, us) => {
  expect(writingLike("de-DE", () => readDay(words, today))).toBe(german);
  expect(writingLike("en-US", () => readDay(words, today))).toBe(us);
});

test("a day is read again as it is written, in each language and way", () => {
  for (const language of languages) {
    speak(language);
    for (const way of [null, ...formats]) {
      writeLike(way);
      for (let month = 1; month <= 12; month += 1) {
        const day = `2027-${String(month).padStart(2, "0")}-05`;
        expect(readDay(dayInWords(day), today)).toBe(day);
      }
    }
  }
  speak(firstLanguage);
});

describe("a value is read as its Property's type", () => {
  test.each<[PropertyType, string, StoredValue | null]>([
    ["text", "  Le\nGuin ", "Le Guin"],
    ["text", "   ", null],
    ["number", "300", 300],
    ["number", "1,200.50", 1200.5],
    ["number", "-3", -3],
    ["number", "−3", -3],
    ["number", ".5", 0.5],
    ["number", "15%", 0.15],
    ["number", "€ 9", 9],
    ["number", "9 €", 9],
    ["number", "12,50", 12.5],
    ["number", "12.50", 12.5],
    ["number", "1.234,50 €", 1234.5],
    ["number", "€1,234.50", 1234.5],
    ["number", "1.200 €", 1200],
    ["number", "€1,200", 1200],
    ["number", "1.200", 1.2],
    ["number", "1,200", 1200],
    ["number", "1e21", 1e21],
    ["number", "-0", 0],
    ["number", "", null],
    ["checkbox", "yes", true],
    ["checkbox", "No", null],
    ["date", "5 Jan", "2027-01-05"],
    ["date", " ", null],
    ["web", "example.com", "https://example.com/"],
    ["web", "kim@example.com", "mailto:kim@example.com"],
  ])("%s %j", (type, words, value) =>
    expect(readValue(property(type), words, today)).toEqual({ value }),
  );

  test.each<[PropertyType, string, string]>([
    ["number", "about 300", "This isn't a number."],
    ["number", "1,5,0", "This isn't a number."],
    ["number", "1e999", "This isn't a number."],
    ["number", "e5", "This isn't a number."],
    ["number", ",", "This isn't a number."],
    ["date", "soon", "This isn't a date. Write it like 5 Jan, 5 Jan 14:30 or 5 Jan to 8 Jan."],
    ["checkbox", "maybe", "This is neither yes nor no."],
    ["web", "beans", "This isn't a web address."],
    ["web", "javascript:alert(1)", "This isn't a web address."],
    ["text", "x".repeat(10_001), "This is longer than 10,000 characters."],
  ])("%s says why it can't read %j", (type, words, trouble) =>
    expect(readValue(property(type), words, today)).toEqual({ trouble }),
  );
});

test.each<[PropertyType, StoredValue, string, string]>([
  ["text", "Le Guin", "Le Guin", "Le Guin"],
  ["number", 1200.5, "1,200.5", "1200.5"],
  ["number", 0.123456, "0.123456", "0.123456"],
  ["number", 0.00001, "0.00001", "0.00001"],
  ["number", 1234567890123456, "1,234,567,890,123,456", "1234567890123456"],
  ["number", 1e21, "1,000,000,000,000,000,000,000", "1e+21"],
  ["checkbox", true, "Yes", "Yes"],
  ["date", "2026-12-29", "Tomorrow", "29 Dec 2026"],
  ["web", "https://www.example.com/beans/", "example.com/beans", "https://www.example.com/beans/"],
  ["web", "mailto:kim@example.com", "kim@example.com", "mailto:kim@example.com"],
])("%s %j is shown as %s, and changed from %s", (type, value, shown, edited) => {
  expect(valueInWords(property(type), value, { today })).toBe(shown);
  expect(valueToEdit(property(type), value)).toBe(edited);
  // Nothing is lost when a field is left as it is.
  expect(readValue(property(type), edited, today)).toEqual({ value });
});

test.each<[PropertyType, StoredValue | null, StoredValue | null | undefined]>([
  ["text", " Le  Guin ", "Le Guin"],
  ["text", "", null],
  ["text", 5, undefined],
  ["number", 5, 5],
  ["number", "5", undefined],
  ["checkbox", true, true],
  ["checkbox", false, null],
  ["checkbox", "true", undefined],
  ["date", "2026-12-28", "2026-12-28"],
  ["date", "2026-02-30", undefined],
  ["date", "Today", undefined],
  ["date", null, null],
])("a %s holds %j as %j", (type, value, kept) =>
  expect(fittingValue(property(type), value)).toBe(kept),
);

const named = (id: string, name: string, deleted = false): Property => ({
  id,
  position: Number(id),
  name,
  type: "text",
  deleted,
});
const there = [named("2", "Length"), named("1", "Author"), named("3", "Shelf", true)];

test.each([
  ["Pages", null],
  ["", null],
  ["length", "There is already a Property called “Length”."],
  [" Author ", "There is already a Property called “Author”."],
  ["Title", "There is already a Property called “Title”."],
  // What is in the Trash keeps no name from others.
  ["Shelf", null],
  ["a[b", "A name can't hold [ ] or \"."],
  ['5"', "A name can't hold [ ] or \"."],
  ["x".repeat(101), "A name has at most 100 characters."],
])("a Property named %j", (name, trouble) =>
  expect(nameTrouble(name, { properties: there })).toBe(trouble),
);

test("a Property may keep its own name, in other capitals too", () => {
  expect(nameTrouble("LENGTH", { properties: there }, "2")).toBeNull();
  expect(nameTrouble("Author", { properties: there }, "2")).toBe(
    "There is already a Property called “Author”.",
  );
});

const taken = (name: string) => `There is already a Property called “${name}”.`;
test("two names from before they counted as the same stay, and only a new or changed one is refused", () => {
  const streets = [named("1", "Straße"), named("2", "STRASSE"), named("3", "Road")];
  expect(nameTrouble("Strasse", { properties: streets })).toBe(taken("STRASSE"));
  expect(nameTrouble("STRASSE", { properties: streets }, "2")).toBeNull();
  expect(nameTrouble("Straße", { properties: streets }, "1")).toBeNull();
  expect(nameTrouble("Strasse", { properties: streets }, "2")).toBe(taken("Straße"));
  expect(nameTrouble("straße", { properties: streets }, "3")).toBe(taken("Straße"));
  expect(nameTrouble("strasse", { properties: streets }, "3")).toBe(taken("STRASSE"));
  expect(nameTrouble("Due  date", { properties: [named("1", "Due date")] })).toBe(
    taken("Due date"),
  );
  expect(freeName("STRASSE", { properties: streets.slice(0, 1) })).toBe("STRASSE 2");
});

test("the rows' titles have a name beside those of the Properties", () => {
  const setup = { properties: there, titleName: "Book" };
  expect(nameTrouble("book", setup)).toBe(taken("Book"));
  // The name it had is free, and another Property's isn't.
  expect(nameTrouble("Title", setup)).toBeNull();
  expect(nameTrouble("Length", setup, titleColumn)).toBe(taken("Length"));
  expect(nameTrouble("BOOK", setup, titleColumn)).toBeNull();
  expect(freeName("Book", setup)).toBe("Book 2");
});

test.each([
  ["book", there, true],
  ["Title", there, true],
  ["Title", [...there, named("4", "Title")], false],
  ["Title", [...there, named("4", "Title", true)], true],
  ["Length", there, false],
])("whether %j means the titles, which are called Book", (name, properties, is) =>
  expect(isTitleNamed(name, { properties, titleName: "Book" })).toBe(is),
);

test("one without a name is called after its type, with the next free number", () => {
  expect(freeName("Text", { properties: there })).toBe("Text");
  expect(freeName("Author", { properties: there })).toBe("Author 2");
  expect(freeName("Author", { properties: [...there, named("4", "author 2")] })).toBe("Author 3");
});

test("a new Database has one table that shows its Properties", () => {
  let count = 0;
  const setup = newSetup([{ name: "Pages", type: "number" }], () => String((count += 1)));
  expect(setup).toEqual({
    properties: [{ id: "1", position: 0, name: "Pages", type: "number", deleted: false }],
    views: [
      {
        id: "2",
        position: 0,
        name: "Table",
        layout: "table",
        by: null,
        folded: [],
        match: "all",
        filters: [],
        sorts: [],
        shown: ["1"],
        widths: {},
        wrapped: [],
        on: null,
        groups: null,
        under: null,
        totals: [],
        chart: { kind: "bars", running: false },
        gallery: { size: "medium", preview: true },
        calendar: { step: "month" },
        timeline: { until: null, step: "month" },
        tiles: [],
        block: null,
        colours: [],
        opens: null,
      },
    ],
  });
});

test("Properties come in their order, a View's in its own, and none from the Trash", () => {
  const setup = { properties: there };
  expect(propertiesOf(setup).map(({ name }) => name)).toEqual(["Author", "Length"]);
  expect(shownIn(setup, { shown: ["2", "3", "gone", "1"] }).map(({ name }) => name)).toEqual([
    "Length",
    "Author",
  ]);
});

test.each<[StoredValue | null, Condition, boolean]>([
  [5, { is: 5 }, true],
  [5, { is: 6 }, false],
  [0, { is: null }, false],
  [null, { is: null }, true],
  [null, { is: false }, true],
  [true, { is: false }, false],
  [true, { is: true }, true],
  ["Le Guin", { is: "le  guin" }, true],
  ["Übergabe", { is: "ubergabe" }, true],
  // "Is not" takes in the empty ones.
  [null, { not: 5 }, true],
  [5, { not: 5 }, false],
  [5, { not: null }, true],
  [null, { not: null }, false],
  [5, { from: 5, to: 9 }, true],
  [10, { from: 5, to: 9 }, false],
  ["2026-12-28", { from: "2026-12-01" }, true],
  ["2026-12-28", { to: "2026-12-27" }, false],
  // Without a due date it is never late.
  [null, { to: "2026-12-27" }, false],
  [null, { from: 0 }, false],
  [5, {}, true],
  // Of Tags all that are asked for, whatever else a row has.
  [["a", "b"], { is: ["b"] }, true],
  [["a"], { is: ["a", "b"] }, false],
  [["a"], { not: ["b"] }, true],
  [null, { is: ["a"] }, false],
  [["a"], { not: null }, true],
])("%j fits %j: %s", (value, condition, answer) => expect(fits(value, condition)).toBe(answer));
