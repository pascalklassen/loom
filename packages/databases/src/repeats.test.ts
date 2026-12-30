import type { DatabaseSetup, Day, Repeat } from "@loom/contract";
import { describe, expect, it } from "vitest";
import {
  broughtInLine,
  nextDays,
  plannedDays,
  repeatInWords,
  repeatOf,
  repeatTrouble,
  tidyRepeat,
  type BroughtInLine,
  type RepeatedRow,
} from "./repeats.ts";
import { setupChanges, withSetupEdit } from "./setup-changes.ts";
import { setupChangesInWords } from "./setup-words.ts";

const from = (day: Day, rest: Partial<Repeat> = {}): Repeat => ({
  every: 1,
  unit: "month",
  from: day,
  ahead: 0,
  ...rest,
});

describe("the days a Template is planned for", () => {
  // The 1st of January 2027 is a Friday.
  it.each<[string, Repeat, Day[]]>([
    ["each day", from("2027-01-01", { unit: "day" }), ["2027-01-01", "2027-01-02", "2027-01-03"]],
    [
      "every tenth day",
      from("2027-01-01", { unit: "day", every: 10 }),
      ["2027-01-01", "2027-01-11", "2027-01-21"],
    ],
    [
      "every other Thursday, from the first there is",
      from("2027-01-01", { unit: "week", every: 2, weekdays: [4] }),
      ["2027-01-07", "2027-01-21", "2027-02-04"],
    ],
    [
      "several weekdays, whose week begins on Monday",
      from("2027-01-06", { unit: "week", every: 2, weekdays: [7, 1, 3] }),
      ["2027-01-06", "2027-01-10", "2027-01-18"],
    ],
    [
      "the weekday it is from, when none is given",
      from("2027-01-01", { unit: "week" }),
      ["2027-01-01", "2027-01-08", "2027-01-15"],
    ],
    [
      "the first of each month",
      from("2027-01-15", { monthday: 1 }),
      ["2027-02-01", "2027-03-01", "2027-04-01"],
    ],
    [
      "every third month, counted from its first",
      from("2026-11-15", { every: 3, monthday: 1 }),
      ["2026-12-01", "2027-03-01", "2027-06-01"],
    ],
    [
      "the 31st, the last day of a shorter month",
      from("2027-01-31", { monthday: 31 }),
      ["2027-01-31", "2027-02-28", "2027-03-31"],
    ],
    [
      "the 30th in a leap year",
      from("2028-01-30", { monthday: 30 }),
      ["2028-01-30", "2028-02-29", "2028-03-30"],
    ],
    ["each year", from("2027-06-05", { unit: "year" }), ["2027-06-05", "2028-06-05", "2029-06-05"]],
    [
      "the 29th of February",
      from("2028-02-29", { unit: "year" }),
      ["2028-02-29", "2029-02-28", "2030-02-28"],
    ],
    ["until a day", from("2027-01-01", { until: "2027-02-01" }), ["2027-01-01", "2027-02-01"]],
  ])("%s", (_name, repeat, days) => {
    expect(nextDays(repeat, repeat.from, 3)).toEqual(days);
    expect(plannedDays(repeat, repeat.from, days.at(-1)!)).toEqual(days);
  });

  it("asked from a later day, goes on as it was counted", () => {
    const bins = from("2027-01-01", { unit: "week", every: 2, weekdays: [4] });
    expect(nextDays(bins, "2027-01-08", 2)).toEqual(["2027-01-21", "2027-02-04"]);
    expect(plannedDays(bins, "2027-01-08", "2027-01-20")).toEqual([]);
  });
});

const made = (of: Day, about: Partial<RepeatedRow> = {}): RepeatedRow => ({
  day: of,
  state: "made",
  page: "there",
  isChanged: false,
  ...about,
});
const day = (at: string): Day => `2027-${at}`;

describe("a Template's rows brought in line", () => {
  const nothing: BroughtInLine = { make: [], bringBack: [], letGo: [], leave: [] };
  const monthly = from("2027-01-01", { ahead: 60 });

  it.each<[string, Parameters<typeof broughtInLine>, Partial<BroughtInLine>]>([
    [
      "a new one makes what is planned from today on",
      [{ ...monthly, from: "2026-06-01" }, day("01-10"), null, []],
      { make: [day("02-01"), day("03-01")] },
    ],
    [
      "one for today, on its day",
      [from(day("01-10")), day("01-10"), null, []],
      { make: [day("01-10")] },
    ],
    [
      "nothing the second time",
      [monthly, day("01-10"), day("01-10"), [made(day("02-01")), made(day("03-01"))]],
      {},
    ],
    [
      "what was missed for two weeks",
      [from(day("01-01"), { unit: "week" }), day("01-20"), day("01-05"), [made(day("01-01"))]],
      { make: [day("01-08"), day("01-15")] },
    ],
    [
      "a day back, as in another time zone, makes nothing twice",
      [
        from(day("01-01"), { unit: "day" }),
        day("01-09"),
        day("01-10"),
        [made(day("01-09")), made(day("01-10"))],
      ],
      { letGo: [day("01-10")] },
    ],
    [
      "one somebody deleted isn't made again",
      [
        monthly,
        day("01-10"),
        day("01-10"),
        [made(day("02-01"), { page: "trash" }), made(day("03-01"), { page: "gone" })],
      ],
      {},
    ],
    [
      "one that isn't planned any more goes, but for one that was changed and one that is over",
      [
        null,
        day("01-10"),
        day("01-10"),
        [made(day("01-01")), made(day("02-01")), made(day("03-01"), { isChanged: true })],
      ],
      { letGo: [day("02-01")] },
    ],
    [
      "planned again, it comes back",
      [
        monthly,
        day("01-10"),
        day("01-10"),
        [made(day("02-01"), { state: "away", page: "trash" }), made(day("03-01"))],
      ],
      { bringBack: [day("02-01")] },
    ],
    [
      "or is made anew, once the Trash is empty",
      [
        monthly,
        day("01-10"),
        day("01-10"),
        [made(day("02-01"), { state: "away", page: "gone" }), made(day("03-01"))],
      ],
      { make: [day("02-01")] },
    ],
    [
      "one that someone took back is theirs",
      [null, day("01-10"), day("01-10"), [made(day("02-01"), { state: "away" })]],
      { leave: [day("02-01")] },
    ],
    [
      "a row that was there before stands for its day",
      [
        monthly,
        day("01-01"),
        null,
        [made(day("01-01"), { state: "theirs" }), made(day("02-01")), made(day("03-01"))],
      ],
      {},
    ],
  ])("%s", (_name, asked, did) => {
    expect(broughtInLine(...asked)).toEqual({ ...nothing, ...did });
  });
});

describe("a repeat in words", () => {
  it.each<[Repeat, string]>([
    [from("2027-01-01", { ahead: 365 }), "every month on the 1st, a year ahead"],
    [from("2027-01-22", { every: 3 }), "every 3 months on the 22nd"],
    [from("2027-01-12", { monthday: 31, ahead: 10 }), "every month on the last day, 10 days ahead"],
    [
      from("2027-01-01", { unit: "week", every: 2, weekdays: [4, 1], ahead: 7 }),
      "every 2 weeks on Monday and Thursday, a week ahead",
    ],
    [from("2027-01-01", { unit: "day", ahead: 1 }), "every day, a day ahead"],
    [from("2028-02-29", { unit: "year", ahead: 91 }), "every year on 29 Feb, 3 months ahead"],
    [from("2027-01-13", { until: "2027-12-31" }), "every month on the 13th, until 31 Dec 2027"],
  ])("%o", (repeat, words) => {
    expect(repeatInWords(repeat)).toBe(words);
  });

  it("says that it begins later, where today is known", () => {
    const words = repeatInWords(from("2027-03-02"), "2026-12-30");
    expect(words).toBe("every month on the 2nd, from 2 Mar 2027");
  });
});

describe("a repeat in a setup", () => {
  const due = { id: "due", position: 1, name: "Due", type: "date", deleted: false } as const;
  const notes = { ...due, id: "notes", name: "Notes", type: "text" } as const;
  const setup: DatabaseSetup = { properties: [due, notes], views: [] };
  const repeat = from("2027-01-01", { date: "due", monthday: 1 });

  it("is a setting of its Template", () => {
    const edit = { type: "setup", of: "template", id: "rent", field: "repeat" } as const;
    const repeats = withSetupEdit(setup, { ...edit, to: repeat, before: null })!;
    expect(repeatOf(repeats, "rent")).toEqual(repeat);
    expect(repeatOf(repeats, "bins")).toBeNull();
    expect(setupChanges(setup, repeats)).toEqual([{ ...edit, to: repeat, before: null }]);
    expect(setupChangesInWords(setup, repeats, () => "Rent")).toEqual([
      "“Rent” makes a row by itself every month on the 1st",
    ]);
    expect(setupChangesInWords(repeats, setup, () => "Rent")).toEqual([
      "“Rent” makes no rows by itself any more",
    ]);
    expect(withSetupEdit(repeats, { ...edit, to: null, before: repeat })).toEqual(setup);
  });

  it("keeps only what its unit needs", () => {
    const all = from("2027-01-01", { weekdays: [5, 1, 5], monthday: 3 });
    expect(tidyRepeat(all)).toEqual(from("2027-01-01", { monthday: 3 }));
    expect(tidyRepeat({ ...all, unit: "week" })).toEqual(
      from("2027-01-01", { unit: "week", weekdays: [1, 5] }),
    );
    expect(tidyRepeat({ ...all, unit: "day" })).toEqual(from("2027-01-01", { unit: "day" }));
  });

  it.each<[Repeat, string | null]>([
    [repeat, null],
    [{ ...repeat, until: "2026-12-31" }, "It would end before it begins."],
    [{ ...repeat, monthday: 31, until: "2027-01-30" }, "There is no such day before it ends."],
    [{ ...repeat, date: "gone" }, "There's no such Property in this Database any more."],
    [{ ...repeat, date: "notes" }, "Only a Date can say which day a row is for."],
  ])("%o: %s", (asked, trouble) => {
    expect(repeatTrouble(setup, asked)).toBe(trouble);
  });
});
