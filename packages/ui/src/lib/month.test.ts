import { writeLike } from "@loom/language";
import { afterEach, expect, test } from "vitest";
import { inFull, ledBy, monthName, monthsOn, weekdays, weeksOf } from "./month.ts";

afterEach(() => writeLike(null));

test.each([
  ["2027-02-10", 4, "2027-02-01", "2027-02-28"],
  ["2026-12-15", 5, "2026-11-30", "2027-01-03"],
  ["2026-08-31", 6, "2026-07-27", "2026-09-06"],
])("the month of %s shows in %i whole weeks", (day, weeks, first, last) => {
  const all = weeksOf(day);
  expect(all).toHaveLength(weeks);
  expect([all[0]![0], all.at(-1)![6]]).toEqual([first, last]);
});

test("another month has the same day, or its last", () => {
  expect(monthsOn("2027-01-31", 1)).toBe("2027-02-28");
  expect(monthsOn("2027-01-05", -1)).toBe("2026-12-05");
});

test.each([
  ["ArrowUp", "2026-12-24"],
  ["ArrowRight", "2027-01-01"],
  ["Home", "2026-12-28"],
  ["End", "2027-01-03"],
  ["Enter", undefined],
])("%s leads from the last day of the year to %s", (key, to) =>
  expect(ledBy(key, "2026-12-31")).toBe(to),
);

test("a day and a month are named whole", () => {
  expect(inFull("2026-12-28")).toBe("Monday, 28 December 2026");
  expect(monthName("2026-12-28")).toBe("December 2026");
});

test("in the US a week begins with Sunday", () => {
  expect(weekdays()[0]).toBe("Monday");
  writeLike("en-US");
  expect(weekdays()[0]).toBe("Sunday");
  const [first] = weeksOf("2027-01-15");
  expect([first![0], first![6]]).toEqual(["2026-12-27", "2027-01-02"]);
  expect([ledBy("Home", "2026-12-31"), ledBy("End", "2026-12-31")]).toEqual([
    "2026-12-27",
    "2027-01-02",
  ]);
  expect(inFull("2026-12-28")).toBe("Monday, December 28, 2026");
});
