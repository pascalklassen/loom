import { expect, test } from "vitest";
import { dateOf, spanOf, type DateSpan } from "./date-value.ts";

const day = "2026-12-28";

test.each<[string, DateSpan]>([
  [day, { from: day, to: day }],
  [`${day}T14:30`, { from: day, at: "14:30", to: day }],
  [`${day}/2026-12-30`, { from: day, to: "2026-12-30" }],
  [`${day}T14:30/${day}T15:30`, { from: day, at: "14:30", to: day, until: "15:30" }],
  [`${day}T22:00/2026-12-29T02:00`, { from: day, at: "22:00", to: "2026-12-29", until: "02:00" }],
  [`${day}T14:30 -0m`, { from: day, at: "14:30", to: day, remind: { minutes: 0 } }],
  [`${day} -1dT18:00`, { from: day, to: day, remind: { before: 1, at: "18:00" } }],
  [
    `${day}/2026-12-30 -0dT09:00`,
    { from: day, to: "2026-12-30", remind: { before: 0, at: "09:00" } },
  ],
])("%s says all its parts, and they say it again", (value, span) => {
  expect(spanOf(value)).toEqual(span);
  expect(dateOf(span)).toBe(value);
});

test.each([
  [`${day}/${day}`, day],
  [`${day}T14:30/${day}T14:30`, `${day}T14:30`],
])("%s is kept as %s", (value, kept) => expect(dateOf(spanOf(value)!)).toBe(kept));

test.each<[string, unknown]>([
  ["a day that no month has", "2026-02-30"],
  ["a time that no clock shows", `${day}T24:00`],
  ["an end before its beginning", `${day}/2026-12-27`],
  ["an end earlier on the same day", `${day}T14:30/${day}T14:00`],
  ["an end with a time where the beginning has none", `${day}/2026-12-30T15:00`],
  ["a beginning with a time where the end has none", `${day}T14:30/2026-12-30`],
  ["minutes before no time", `${day} -30m`],
  ["more than a year before", `${day} -366dT09:00`],
  ["seconds", `${day}T14:30:00`],
  ["words", "tomorrow"],
  ["nothing", ""],
  ["a number", 20261228],
])("%s is no Date", (_, value) => expect(spanOf(value)).toBeNull());
