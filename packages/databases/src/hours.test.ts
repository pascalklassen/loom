// Where rows stand in the hours of a day, and what they hold at another time.

import type { RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  anHourAt,
  atMinute,
  blocksIn,
  endingAtMinute,
  hasHours,
  hoursOf,
  hoursShown,
  laterByMinutes,
  nearestStep,
  withoutHours,
} from "./index.ts";

const day = "2026-12-28";
const next = "2026-12-29";
const at = (clock: string, on = day) => `${on}T${clock}`;
const from = (begins: string, ends: string, last = day) => `${at(begins)}/${at(ends, last)}`;
const h = (hours: number, minutes = 0) => hours * 60 + minutes;

test.each([
  [day, false],
  [`${day}/${next}`, false],
  [at("14:30"), true],
  [from("14:30", "16:00"), true],
  [from("22:00", "01:00", next), true],
  [from("14:30", "14:30", next), false],
  [from("09:00", "17:00", "2026-12-30"), false],
  ["", false],
  [undefined, false],
])("whether %o stands at its hours: %o", (value, stands) => {
  expect(hasHours(value)).toBe(stands);
});

const whole = { isFromBefore: false, goesOn: false };
test.each([
  [day, []],
  [from("14:30", "16:00"), [{ day, from: h(14, 30), to: h(16), ...whole }]],
  // Without an end, or a short one, it is as long as its words need.
  [at("14:30"), [{ day, from: h(14, 30), to: h(15), ...whole }]],
  [from("14:30", "14:35"), [{ day, from: h(14, 30), to: h(15), ...whole }]],
  [at("23:50"), [{ day, from: h(23, 30), to: h(24), ...whole }]],
  [from("22:00", "00:00", next), [{ day, from: h(22), to: h(24), ...whole }]],
  [
    from("22:00", "01:00", next),
    [
      { day, from: h(22), to: h(24), isFromBefore: false, goesOn: true },
      { day: next, from: 0, to: h(1), isFromBefore: true, goesOn: false },
    ],
  ],
])("%s stands at its hours", (value, hours) => {
  expect(hoursOf(value)).toEqual(hours);
});

/** Each row of the day with its column, and how many there are. */
const placed = (held: Record<string, string>) => {
  const rows = Object.keys(held).map((id) => ({ id }));
  const valuesOf = (id: string): RowValues => ({ due: held[id]! });
  const blocks = blocksIn(rows, { on: { id: "due" }, valuesOf, stretch: { from: day, to: day } });
  return (blocks.get(day) ?? []).map(({ row, column, columns }) => [row.id, column, columns]);
};

describe("rows at the same time", () => {
  test("stand side by side", () => {
    expect(placed({ b: from("09:30", "11:00"), a: from("09:00", "10:00") })).toEqual([
      ["a", 0, 2],
      ["b", 1, 2],
    ]);
  });

  test("one that begins as another ends has the whole width", () => {
    expect(placed({ a: from("09:00", "10:00"), b: from("10:00", "11:00") })).toEqual([
      ["a", 0, 1],
      ["b", 0, 1],
    ]);
  });

  test("a place that is free again is taken, and all that touch are as wide", () => {
    expect(
      placed({
        long: from("09:00", "12:00"),
        a: from("09:00", "10:00"),
        b: from("10:30", "11:00"),
        later: from("12:00", "13:00"),
      }),
    ).toEqual([
      ["long", 0, 2],
      ["a", 1, 2],
      ["b", 1, 2],
      ["later", 0, 1],
    ]);
  });

  test("other days and rows without a time aren't among them", () => {
    expect(placed({ a: day, b: at("09:00", next) })).toEqual([]);
  });
});

test("the hours of a working day show, and as far as the rows go", () => {
  expect(hoursShown([])).toEqual({ from: 8, to: 20 });
  expect(hoursShown([{ from: h(6, 45), to: h(8) }])).toEqual({ from: 6, to: 20 });
  expect(hoursShown([{ from: h(19), to: h(21, 15) }])).toEqual({ from: 8, to: 22 });
});

test("what is dragged goes a quarter of an hour at a time", () => {
  expect([h(9, 7), h(9, 8), h(9, 22)].map(nearestStep)).toEqual([h(9), h(9, 15), h(9, 15)]);
});

test.each([
  // As long as it is, with its reminder.
  [`${from("14:30", "16:00")} -30m`, next, h(9), `${at("09:00", next)}/${at("10:30", next)} -30m`],
  [at("14:30"), day, h(9, 15), at("09:15")],
  [from("14:00", "16:00"), day, h(23), from("23:00", "01:00", next)],
  // What had no time takes an hour.
  [null, day, h(9), from("09:00", "10:00")],
  [day, next, h(9), `${at("09:00", next)}/${at("10:00", next)}`],
  // Dragged by its middle over the start of the day.
  [from("14:00", "16:00"), day, -30, `2026-12-27T23:30/${at("01:30")}`],
  [`${day}/2026-12-30`, next, h(9), `${next}/2026-12-31`],
])("%s at another time", (value, on, minutes, then) => {
  expect(atMinute(value, on, minutes)).toBe(then);
});

test("a new one takes an hour", () => {
  expect(anHourAt(day, h(23, 30))).toBe(from("23:30", "00:30", next));
});

test.each([
  [from("14:30", "16:00"), day, h(17), from("14:30", "17:00")],
  [at("14:30"), day, h(15), from("14:30", "15:00")],
  [from("14:30", "16:00"), day, h(9), from("14:30", "14:45")],
  [from("22:00", "23:00"), day, h(24), from("22:00", "00:00", next)],
  [from("22:00", "01:00", next), next, h(2), from("22:00", "02:00", next)],
  // It stays shorter than a day.
  [from("22:00", "01:00", next), next, h(23), from("22:00", "21:45", next)],
  [day, day, h(9), day],
])("%s with another end", (value, on, minutes, then) => {
  expect(endingAtMinute(value, on, minutes)).toBe(then);
});

test("later and earlier, as a whole and at its end", () => {
  expect(laterByMinutes(from("14:30", "16:00"), 15, "all")).toBe(from("14:45", "16:15"));
  expect(laterByMinutes(at("00:00"), -15, "all")).toBe("2026-12-27T23:45");
  expect(laterByMinutes(from("14:30", "16:00"), -15, "end")).toBe(from("14:30", "15:45"));
  expect(laterByMinutes(at("14:30"), 15, "end")).toBe(from("14:30", "14:45"));
});

test("for the whole day it has no hours, and no reminder that goes by them", () => {
  expect(withoutHours(from("22:00", "01:00", next), next)).toBe(next);
  expect(withoutHours(`${at("14:30")} -30m`, day)).toBe(day);
  expect(withoutHours(`${at("14:30")} -1dT18:00`, next)).toBe(`${next} -1dT18:00`);
});
