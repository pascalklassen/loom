import type { DatabaseSetup, Property, Reminder, RowValues, ValuesOfRow } from "@loom/contract";
import { describe, expect, it } from "vitest";
import {
  comingReminders,
  dueReminders,
  mayBeDue,
  remindedInWords,
  tidyReminders,
  type Moment,
} from "./reminders.ts";
import { beforeInWords, minutesInWords, remindersInWords } from "./reminder-words.ts";

const due = (...remind: Reminder[]): Property => ({
  id: "due",
  position: 0,
  name: "Due",
  type: "date",
  deleted: false,
  remind,
});
const status: Property = {
  id: "status",
  position: 1,
  name: "Status",
  type: "status",
  deleted: false,
  options: [
    { id: "todo", name: "To do", position: 0, part: "todo", deleted: false },
    { id: "done", name: "Done", position: 1, part: "done", deleted: false },
  ] as Property["options"] & object,
};
const onTheDay: Reminder = { before: 0, at: "09:00" };
const theEvening: Reminder = { before: 1, at: "18:00" };
const aWeek: Reminder = { before: 7, at: "09:00" };
const setupOf = (...properties: Property[]): DatabaseSetup => ({ properties, views: [] });

/** What is said between two moments of a row that is due on the 10th: each as "due before". */
const said = (
  from: Moment,
  to: Moment,
  values: RowValues = {},
  setup = setupOf(due(aWeek, theEvening, onTheDay), status),
) =>
  dueReminders(
    { setup, rows: [{ page: "books", values: { due: "2027-01-10", ...values } }] },
    from,
    to,
  ).map(({ moment }) => 10 - Number(moment.slice(8, 10)));

describe("what is due", () => {
  it.each<[string, Moment, Moment, number[]]>([
    ["at its minute", "2027-01-10T08:59", "2027-01-10T09:00", [0]],
    ["not the minute before", "2027-01-10T08:58", "2027-01-10T08:59", []],
    ["not once more the minute after", "2027-01-10T09:00", "2027-01-10T09:01", []],
    ["on the evening before", "2027-01-09T17:59", "2027-01-09T18:00", [1]],
    ["a week before", "2027-01-02T20:00", "2027-01-03T09:30", [7]],
    ["the last of those missed, once", "2027-01-01T09:00", "2027-01-10T12:00", [0]],
    ["also what was missed the day before", "2027-01-08T09:00", "2027-01-10T07:00", [1]],
    ["nothing once its day is over", "2027-01-01T09:00", "2027-01-11T00:00", []],
    ["nothing where the clock went back", "2027-01-10T09:30", "2027-01-10T08:30", []],
  ])("%s", (_name, from, to, expected) => {
    expect(said(from, to)).toEqual(expected);
  });

  const day = ["2027-01-10T00:00", "2027-01-10T12:00"] as const;
  it("is nothing for a row that is done, or without a day", () => {
    expect(said(...day, { status: "todo" })).toEqual([0]);
    expect(said(...day, { status: "done" })).toEqual([]);
    expect(
      dueReminders({ setup: setupOf(due(onTheDay)), rows: [{ page: "a", values: {} }] }, ...day),
    ).toEqual([]);
  });

  it("is nothing for a Date in the Trash", () => {
    const gone = setupOf({ ...due(onTheDay), deleted: true });
    expect(said(...day, {}, gone)).toEqual([]);
  });
});

/** The moments between two others that are said of rows due then, by one Property. */
const saidOf = (when: string, from: Moment, to: Moment, ...remind: Reminder[]) =>
  dueReminders(
    { setup: setupOf(due(...remind)), rows: [{ page: "a", values: { due: when } }] },
    from,
    to,
  ).map(({ day, at, moment }) => [moment, day, at]);

describe("a Date with a time", () => {
  const halfAnHour: Reminder = { minutes: 30 };
  const [morning, evening] = ["2027-01-10T08:00", "2027-01-10T22:00"] as const;
  const call = "2027-01-10T14:30";

  it("is said so many minutes before it", () => {
    expect(saidOf(call, "2027-01-10T13:59", "2027-01-10T14:00", halfAnHour)).toEqual([
      ["2027-01-10T14:00", "2027-01-10", "14:30"],
    ]);
    expect(saidOf(call, "2027-01-10T14:00", "2027-01-10T14:29", halfAnHour)).toEqual([]);
    expect(saidOf(call, morning, evening, { minutes: 0 })).toEqual([
      ["2027-01-10T14:30", "2027-01-10", "14:30"],
    ]);
  });
  it("is said the day before where the minutes reach back into it", () => {
    expect(saidOf("2027-01-11T00:15", "2027-01-10T23:00", "2027-01-10T23:50", halfAnHour)).toEqual([
      ["2027-01-10T23:45", "2027-01-11", "00:15"],
    ]);
  });
  it("is nothing by minutes for a whole day", () => {
    expect(saidOf("2027-01-10", morning, evening, halfAnHour)).toEqual([]);
    expect(saidOf("2027-01-10", morning, evening, halfAnHour, onTheDay)).toHaveLength(1);
  });
  it("is said by a reminder of its own, beside the Property's", () => {
    expect(saidOf(`${call} -10m`, morning, evening)).toEqual([
      ["2027-01-10T14:20", "2027-01-10", "14:30"],
    ]);
    expect(saidOf("2027-01-10 -0dT11:00", morning, evening)).toEqual([
      ["2027-01-10T11:00", "2027-01-10", undefined],
    ]);
    const all = comingReminders(
      { setup: setupOf(due(onTheDay)), rows: [{ page: "a", values: { due: `${call} -10m` } }] },
      morning,
      "2027-01-10",
    );
    expect(all.map(({ moment }) => moment)).toEqual(["2027-01-10T09:00", "2027-01-10T14:20"]);
  });
});

describe("what is still to come", () => {
  const rows: ValuesOfRow[] = [
    { page: "books", values: { due: "2027-01-10" } },
    { page: "records", values: { due: "2027-01-11" } },
    { page: "keys", values: { due: "2027-01-10", status: "done" } },
  ];
  const coming = (after: Moment, until: string, ...remind: Reminder[]) =>
    comingReminders({ setup: setupOf(due(...remind), status), rows }, after, until).map(
      ({ moment, due: all }) => [moment, ...all.map(({ page }) => page)],
    );
  it("is every reminder at its own time, through the last day", () => {
    expect(coming("2027-01-09T12:00", "2027-01-10", onTheDay, theEvening)).toEqual([
      ["2027-01-09T18:00", "books"],
      ["2027-01-10T09:00", "books"],
      ["2027-01-10T18:00", "records"],
    ]);
  });
  it("is none whose minute is there or over", () => {
    expect(coming("2027-01-10T09:00", "2027-01-31", onTheDay)).toEqual([
      ["2027-01-11T09:00", "records"],
    ]);
    expect(coming("2027-01-01T09:00", "2027-01-31")).toEqual([]);
  });
});

describe("whether the rows have to be read at all", () => {
  it.each<[Moment, Moment, boolean]>([
    ["2027-01-10T08:59", "2027-01-10T09:00", true],
    ["2027-01-10T09:00", "2027-01-10T09:01", false],
    ["2027-01-10T23:00", "2027-01-11T08:59", false],
    ["2027-01-10T23:00", "2027-01-11T09:00", true],
    ["2027-01-10T08:00", "2027-01-11T01:00", true],
    ["2027-01-10T10:00", "2027-01-12T01:00", true],
    ["2027-01-10T10:00", "2027-01-10T09:00", false],
  ])("from %s until %s: %s", (from, to, expected) => {
    expect(mayBeDue(setupOf(due(onTheDay)), from, to)).toBe(expected);
  });
});

it("has each reminder once, where it stood first", () => {
  expect(tidyReminders([onTheDay, theEvening, onTheDay, aWeek])).toEqual([
    onTheDay,
    theEvening,
    aWeek,
  ]);
});

it("says how long before its time", () => {
  expect([0, 1, 30, 60, 90, 120].map(minutesInWords)).toEqual([
    "At its time",
    "1 minute before",
    "30 minutes before",
    "An hour before",
    "90 minutes before",
    "2 hours before",
  ]);
  expect(remindersInWords([{ minutes: 10 }, onTheDay, { minutes: 60 }])).toBe(
    "on the day at 09:00, an hour before and 10 minutes before",
  );
});

it("says when", () => {
  expect([0, 1, 3, 7, 14, 30].map(beforeInWords)).toEqual([
    "On the day",
    "The day before",
    "3 days before",
    "A week before",
    "2 weeks before",
    "30 days before",
  ]);
  expect(remindersInWords([onTheDay, theEvening])).toBe(
    "the day before at 18:00 and on the day at 09:00",
  );
});

describe("the message", () => {
  const today = "2027-01-10";
  const about = (day: string, ...titles: string[]) =>
    remindedInWords(
      {
        day,
        database: { id: "loans", title: "Loans" },
        rows: titles.map((title) => ({ id: title, title })),
      },
      today,
    );
  it("names one row with its day", () => {
    expect(about("2027-01-11", "Return the books")).toEqual({
      title: "Tomorrow: Return the books",
      body: "Loans",
    });
    expect(about("2027-02-01", "")).toEqual({ title: "1 Feb: Untitled", body: "Loans" });
  });
  it("counts several, and names the first of them", () => {
    expect(about("2027-01-11", "Books", "Records")).toEqual({
      title: "2 for tomorrow",
      body: "Books, Records",
    });
    expect(about("2027-01-13", ..."abcdefg")).toEqual({
      title: "7 for Wednesday",
      body: "a, b, c, d, e, and 2 more",
    });
  });
});
