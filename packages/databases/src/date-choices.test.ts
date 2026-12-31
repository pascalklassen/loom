// What "@" offers in a Page's text for words that say a day.

import { firstLanguage, speak } from "@loom/language";
import { afterEach, expect, test } from "vitest";
import { datesFor } from "./index.ts";

/** A Monday. */
const today = "2026-12-28";
const offered = (words: string) =>
  datesFor(words, today).map(({ value, name }) => `${name} = ${value}`);
const isSaid = (words: string) => datesFor(words, today).map((each) => each.isSaid);

afterEach(() => speak(firstLanguage));

test.each([
  ["", ["Today = 2026-12-28", "Remind me: Tomorrow, 09:00 = 2026-12-29 -0dT09:00"]],
  ["Tomorrow", ["Tomorrow = 2026-12-29"]],
  ["to", ["Today = 2026-12-28", "Tomorrow = 2026-12-29"]],
  ["t", ["Today = 2026-12-28", "Tomorrow = 2026-12-29", "Thursday = 2026-12-31"]],
  ["fri", ["Friday = 2027-01-01"]],
  ["5 Jan 14:30", ["5 Jan 2027, 14:30 = 2027-01-05T14:30"]],
  // The rest of the time is still to come.
  ["tomorrow at", ["Tomorrow = 2026-12-29"]],
  ["tomorrow a", ["Tomorrow = 2026-12-29"]],
  ["tomorrow at 14:3", ["Tomorrow = 2026-12-29"]],
  ["rem", ["Remind me: Tomorrow, 09:00 = 2026-12-29 -0dT09:00"]],
  [
    "remind me",
    [
      "Remind me: Tomorrow, 09:00 = 2026-12-29 -0dT09:00",
      "Remind me: 4 Jan 2027, 09:00 = 2027-01-04 -0dT09:00",
    ],
  ],
  ["remind me on Friday", ["Remind me: Friday, 09:00 = 2027-01-01 -0dT09:00"]],
  ["Remind me tomorrow at 14:30", ["Remind me: Tomorrow, 14:30 = 2026-12-29T14:30 -0m"]],
  ["beans", []],
  ["today I went", []],
])("%s", (words, choices) => expect(offered(words)).toEqual(choices));

test("only a day that is said in full comes before what else there is", () => {
  expect(["tomorrow", "5 Jan", "remind me"].flatMap(isSaid)).not.toContain(false);
  expect(["", "to", "mon", "rem"].flatMap(isSaid)).not.toContain(true);
});

test("German words are read, and answered in German", () => {
  speak("de-DE");
  expect(offered("erinnere mich am 5. März")).toEqual([
    "Erinnere mich: 5. März 2027, 09:00 = 2027-03-05 -0dT09:00",
  ]);
  expect(offered("über")).toEqual([]);
});
