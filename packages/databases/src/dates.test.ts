// A Date with a time and an end: what people write for one, how it is said, and where it
// stands in all that asks about days.

import type { Property, StoredValue } from "@loom/contract";
import { firstLanguage, formats, languages, speak, writeLike } from "@loom/language";
import { afterEach, describe, expect, test } from "vitest";
import {
  anHourLong,
  dateInWords,
  endingAt,
  endingOn,
  fits,
  groupOf,
  movedTo,
  onTimeline,
  reachingTo,
  readClock,
  readDate,
  restInWords,
  rowsByDay,
  startingAt,
  taskGroupOf,
  throughTheDay,
  valuePutInto,
  type Condition,
} from "./index.ts";

/** A Monday. */
const today = "2026-12-28";

afterEach(() => {
  speak(firstLanguage);
  writeLike(null);
});

describe("what is typed", () => {
  test.each([
    ["tomorrow", "2026-12-29"],
    ["tomorrow 14:30", "2026-12-29T14:30"],
    ["Tomorrow, 2:30 PM", "2026-12-29T14:30"],
    ["tomorrow at 9am", "2026-12-29T09:00"],
    ["5 Jan 12 am", "2027-01-05T00:00"],
    ["5 Jan 12 pm", "2027-01-05T12:00"],
    // Today is Monday, so Monday is a week from now.
    ["Friday", "2027-01-01"],
    ["fri 14:30", "2027-01-01T14:30"],
    ["Montag", "2027-01-04"],
    ["Wednesday to Friday", "2026-12-30/2027-01-01"],
    // A time alone is today's.
    ["9:05", "2026-12-28T09:05"],
    ["2pm–3pm", "2026-12-28T14:00/2026-12-28T15:00"],
    ["2-3pm", "2026-12-28T14:00/2026-12-28T15:00"],
    ["tomorrow 14:30 to 15:30", "2026-12-29T14:30/2026-12-29T15:30"],
    ["tomorrow 14:30-15:30", "2026-12-29T14:30/2026-12-29T15:30"],
    ["22:00–02:00", "2026-12-28T22:00/2026-12-29T02:00"],
    ["5 Jan to 8 Jan", "2027-01-05/2027-01-08"],
    ["from 5 Jan until 8 Jan", "2027-01-05/2027-01-08"],
    // The end is seen from the beginning, so that it comes after it.
    ["30 Dec - 2 Jan", "2026-12-30/2027-01-02"],
    ["5 Jan 22:00 to 6 Jan 1:00", "2027-01-05T22:00/2027-01-06T01:00"],
    ["2027-01-05T14:30", "2027-01-05T14:30"],
    ["2027-01-05/2027-01-05", "2027-01-05"],
  ])("%s is %s", (words, value) => expect(readDate(words, today)).toBe(value));

  test.each([
    ["morgen 14:30 Uhr", "2026-12-29T14:30"],
    ["morgen um 14 Uhr", "2026-12-29T14:00"],
    ["morgen 14.30 Uhr", "2026-12-29T14:30"],
    ["morgen 14–15 Uhr", "2026-12-29T14:00/2026-12-29T15:00"],
    ["vom 5. Jan. bis 8. Jan.", "2027-01-05/2027-01-08"],
    ["5.1. bis 8.1.", "2027-01-05/2027-01-08"],
  ])("%s is %s", (words, value) => {
    speak("de-DE");
    expect(readDate(words, today)).toBe(value);
  });

  test.each([
    "25:00",
    "13pm",
    "0 am",
    "tomorrow 14:75",
    "5 Jan to 3 Dec 2026",
    "5 Jan 14:30 to 8 Jan",
    "to 5 Jan",
    "11am–9am",
    "soon",
    "",
  ])("%j is none", (words) => expect(readDate(words, today)).toBeNull());

  test("is read again as it is written, in each language and way", () => {
    const values = [
      "2027-03-05",
      "2027-03-05T00:00",
      "2027-03-05T14:30",
      "2027-03-05/2027-05-08",
      "2027-03-05T09:00/2027-03-05T12:30",
      "2027-03-05T22:00/2027-03-06T02:00",
    ];
    for (const language of languages) {
      speak(language);
      for (const way of [null, ...formats]) {
        writeLike(way);
        for (const value of values) {
          const words = dateInWords(value);
          expect([words, readDate(words, today)]).toEqual([words, value]);
        }
      }
    }
  });
});

describe("in words", () => {
  test.each([
    ["2026-12-29T14:30", "Tomorrow, 14:30"],
    ["2026-12-28T09:00/2026-12-28T10:15", "Today, 09:00–10:15"],
    ["2027-01-01/2027-01-05", "Friday to 5 Jan 2027"],
    ["2026-12-28T22:00/2026-12-29T02:00", "Today, 22:00 to Tomorrow, 02:00"],
    // Its reminder is said beside it, not in it.
    ["2026-12-29T14:30 -30m", "Tomorrow, 14:30"],
  ])("%s is %s", (value, words) => expect(dateInWords(value, today)).toBe(words));

  test("by the clock of the US, where the person has it so", () => {
    writeLike("en-US");
    expect(dateInWords("2027-01-05T14:30", today)).toBe("Jan 5, 2027, 2:30 PM");
  });
});

test.each([
  ["2026-12-28", "2027-01-05", "2027-01-05"],
  [
    "2026-12-28T14:30/2026-12-28T15:30 -30m",
    "2027-01-05",
    "2027-01-05T14:30/2027-01-05T15:30 -30m",
  ],
  ["2026-12-28/2026-12-30", "2026-12-31", "2026-12-31/2027-01-02"],
])("%s moved to %s is %s", (value, day, moved) => {
  expect(movedTo(value, day)).toBe(moved);
  expect(valuePutInto({ type: "date" } as Property, value, day)).toBe(moved);
});

test.each([
  ["2026-12-28", "2026-12-30", "2026-12-28/2026-12-30"],
  ["2026-12-28/2026-12-30", "2026-12-28", "2026-12-28"],
  ["2026-12-28/2026-12-30", "2026-12-01", "2026-12-28"],
  ["2026-12-28T14:30", "2026-12-29", "2026-12-28T14:30/2026-12-29T14:30"],
  ["2026-12-28T14:30/2026-12-28T15:30", "2026-12-29", "2026-12-28T14:30/2026-12-29T15:30"],
  ["2026-12-28T22:00/2026-12-29T02:00", "2026-12-28", "2026-12-28T22:00"],
])("%s ending on %s is %s", (value, day, ending) => expect(endingOn(value, day)).toBe(ending));

describe("among days", () => {
  const trip = "2026-12-27/2026-12-30";
  const call = "2026-12-28T14:30";

  test.each<[StoredValue, Condition, boolean]>([
    [call, { is: today }, true],
    [call, { is: call }, true],
    [call, { is: "2026-12-28T15:00" }, false],
    [call, { not: today }, false],
    [call, { to: today }, true],
    [trip, { is: today }, true],
    [trip, { from: "2026-12-30" }, true],
    [trip, { from: "2026-12-31" }, false],
    // It has begun before, but isn't over.
    [trip, { endsBefore: today }, false],
    [trip, { endsBefore: "2026-12-31" }, true],
  ])("%s fits %j: %s", (value, condition, answer) => {
    expect(fits(value, condition)).toBe(answer);
  });

  test.each([
    [trip, "today"],
    [call, "today"],
    ["2026-12-26/2026-12-27", "overdue"],
    ["2027-01-04/2027-01-20", "next-7-days"],
  ])("a Task due %s is under %s", (due, group) => expect(taskGroupOf(due, today)).toBe(group));

  test("a row stands on its first day, and a timeline has all of them", () => {
    const on = { id: "on", type: "date" } as Property;
    const held: Record<string, string> = { trip, call };
    const rows = Object.keys(held).map((id) => ({ id }));
    const valuesOf = (id: string) => ({ on: held[id]! });
    expect([...rowsByDay(rows, { on, valuesOf }).days.keys()]).toEqual(["2026-12-27", today]);
    expect(groupOf({ by: on, step: "day" }, trip)).toBe("2026-12-27");
    const stretch = { from: "2026-12-01", to: "2026-12-31" };
    const { shown } = onTimeline(rows, { on, until: null, valuesOf, stretch });
    expect(shown.map(({ span }) => span)).toEqual([
      { from: "2026-12-27", to: "2026-12-30" },
      { from: today, to: today },
    ]);
  });
});

test.each([
  ["14:30", "14:30"],
  ["1430", "14:30"],
  ["930", "09:30"],
  ["9", "09:00"],
  ["14.30 Uhr", "14:30"],
  ["2pm", "14:00"],
  ["2:30 PM", "14:30"],
  ["25", null],
  ["tomorrow 14:30", null],
  ["", null],
])("the time %j is %s", (words, time) => expect(readClock(words)).toBe(time));

test.each([
  ["2026-12-28", "14:30", "2026-12-28T14:30"],
  ["2026-12-28T14:30/2026-12-28T15:30", "16:00", "2026-12-28T16:00/2026-12-28T17:00"],
  ["2026-12-28T14:30/2026-12-28T15:30", "23:30", "2026-12-28T23:30/2026-12-29T00:30"],
  ["2026-12-28/2026-12-30", "09:00", "2026-12-28T09:00/2026-12-30T09:00"],
  ["2026-12-28T09:00/2026-12-30T12:00", "10:00", "2026-12-28T10:00/2026-12-30T12:00"],
  ["2026-12-28T09:00/2026-12-30T12:00 -30m", null, "2026-12-28/2026-12-30"],
  ["2026-12-28T09:00 -1dT18:00", null, "2026-12-28 -1dT18:00"],
])("%s from %s on is %s", (value, time, starting) =>
  expect(startingAt(value, time)).toBe(starting),
);

test.each([
  ["2026-12-28T14:30", "16:00", "2026-12-28T14:30/2026-12-28T16:00"],
  ["2026-12-28T22:00", "02:00", "2026-12-28T22:00/2026-12-29T02:00"],
  ["2026-12-28T14:30/2026-12-30T10:00", "09:00", "2026-12-28T14:30/2026-12-30T09:00"],
  ["2026-12-28T14:30/2026-12-30T10:00", null, "2026-12-28T14:30"],
  ["2026-12-28/2026-12-30", null, "2026-12-28"],
])("%s until %s is %s", (value, time, ending) => expect(endingAt(value, time)).toBe(ending));

test("an end that is picked before the first day begins it, and one that is added is an hour later", () => {
  expect(reachingTo("2026-12-28", "2026-12-30")).toBe("2026-12-28/2026-12-30");
  expect(reachingTo("2026-12-28", "2026-12-26")).toBe("2026-12-26/2026-12-28");
  expect(anHourLong("2026-12-28T23:15")).toBe("2026-12-28T23:15/2026-12-29T00:15");
});

test.each([
  ["2026-12-28", ""],
  ["2026-12-28T14:30", "14:30"],
  ["2026-12-28T14:30/2026-12-28T15:30", "14:30–15:30"],
  ["2026-12-28/2026-12-30", "to Wednesday"],
  ["2026-12-28T22:00/2026-12-29T02:00", "22:00 to Tomorrow, 02:00"],
])("beside its first day %s says %j", (value, words) =>
  expect(restInWords(value, today)).toBe(words),
);

test("the rows of a day go from morning to evening, under those for all of it", () => {
  const on = { id: "on", type: "date" } as Property;
  const held: Record<string, string> = {
    late: `${today}T18:00`,
    all: today,
    early: `${today}T08:00`,
  };
  const rows = Object.keys(held).map((id) => ({ id }));
  const sorted = throughTheDay(rows, { on, valuesOf: (id) => ({ on: held[id]! }) });
  expect(sorted.map(({ id }) => id)).toEqual(["all", "early", "late"]);
});
