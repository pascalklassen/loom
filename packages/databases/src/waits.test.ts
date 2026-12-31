import type { Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  daysTooEarly,
  makesWait,
  movedAlong,
  waitingFor,
  waitsOf,
  waitsThrough,
  waitsTrouble,
  type WaitDates,
} from "./waits.ts";

const home = "00000000-0000-4000-8000-0000000000ff";
const property = (nth: number, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id: `00000000-0000-4000-8000-00000000000${nth}`,
  name: `${type} ${nth}`,
  type,
  position: nth,
  deleted: false,
  ...more,
});
const by = property(1, "pages", { linksTo: home });
const starts = property(2, "date");
const ends = property(3, "date");
const setup = { properties: [by, starts, ends] };
const waits = { by: by.id, moves: { from: starts.id, until: ends.id } };

describe("what rows wait by", () => {
  test("is a Property that links to rows of the same Database, and isn't the other side of one", () => {
    expect(makesWait(by, home)).toBe(true);
    expect(makesWait({ type: "pages" }, home)).toBe(false);
    expect(makesWait({ ...by, linksTo: starts.id }, home)).toBe(false);
    expect(makesWait({ ...by, mirrors: starts.id }, home)).toBe(false);
  });

  test("counts for as long as it is there", () => {
    expect(waitsOf({ ...setup, waits }, home)).toEqual({
      by,
      moves: { from: starts, until: ends },
    });
    expect(waitsOf(setup, home)).toBeNull();
    const without = (id: string) => ({
      waits,
      properties: setup.properties.map((each) =>
        each.id === id ? { ...each, deleted: true } : each,
      ),
    });
    expect(waitsOf(without(by.id), home)).toBeNull();
    expect(waitsOf(without(starts.id), home)).toEqual({ by, moves: null });
    expect(waitsOf(without(ends.id), home)).toEqual({ by, moves: { from: starts, until: null } });
  });

  test("is refused for what can't say it", () => {
    expect(waitsTrouble(setup, home, waits)).toBeNull();
    expect(waitsTrouble(setup, home, { by: starts.id, moves: null })).toMatch("Pages Property");
    expect(waitsTrouble(setup, home, { ...waits, moves: { from: by.id, until: null } })).toMatch(
      "Dates",
    );
  });
});

const alone: WaitDates = { from: starts, until: null };
const both: WaitDates = { from: starts, until: ends };
const on = (from: string | null, to?: string): RowValues => ({
  ...(from ? { [starts.id]: from } : {}),
  ...(to ? { [ends.id]: to } : {}),
});

test("a row begins on the day after, or on the same one once the other's time is over", () => {
  const early = (row: string, other: string) => daysTooEarly(on(row), on(other), alone);
  expect(early("2026-12-16", "2026-12-15")).toBe(0);
  expect(early("2026-12-15", "2026-12-15")).toBe(1);
  expect(early("2026-12-15", "2026-12-14/2026-12-18")).toBe(4);
  expect(early("2026-12-15T14:00", "2026-12-15T09:00/2026-12-15T14:00")).toBe(0);
  expect(early("2026-12-15T13:00", "2026-12-15T09:00/2026-12-15T14:00")).toBe(1);
  expect(early("2026-12-15T13:00", "2026-12-15")).toBe(1);
  expect(daysTooEarly(on(null), on("2026-12-15"), alone)).toBe(0);
  // One that ends before it begins is over on its first day.
  expect(daysTooEarly(on("2026-12-16"), on("2026-12-15", "2026-12-10"), both)).toBe(0);
});

/** What moves once `before` of some rows became what `rows` say; each waits for what `links` say. */
function along(
  rows: Record<string, RowValues>,
  links: Record<string, string[]>,
  before: Record<string, RowValues>,
  { dates = alone, done = [] }: { dates?: WaitDates; done?: string[] } = {},
) {
  const waiting = waitingFor(
    Object.keys(rows).map((id) => ({ id })),
    by,
    (id) => ({ [by.id]: links[id] ?? [] }),
  );
  const moved = movedAlong(dates, {
    given: new Map(Object.entries(before)),
    waiting,
    valuesOf: (id) => rows[id]!,
    isDone: (id) => done.includes(id),
  });
  return Object.fromEntries(
    [...moved].map(([id, values]) => [id, dates.until ? values : values[starts.id]]),
  );
}

describe("rows that wait move along", () => {
  test("as far as they have to, one after the other, with their times and as long as they are", () => {
    expect(
      along(
        {
          hull: on("2026-12-14/2026-12-17"),
          mast: on("2026-12-16T09:00/2026-12-17T12:00"),
          sails: on("2026-12-18"),
          launch: on("2026-12-24"),
        },
        { mast: ["hull"], sails: ["mast"], launch: ["sails"] },
        { hull: on("2026-12-14/2026-12-15") },
      ),
    ).toEqual({ mast: "2026-12-18T09:00/2026-12-19T12:00", sails: "2026-12-20" });
  });

  test("by both Dates where another one says when a row ends", () => {
    expect(
      along(
        { hull: on("2026-12-14", "2026-12-17"), mast: on("2026-12-16", "2026-12-18") },
        { mast: ["hull"] },
        { hull: on("2026-12-14", "2026-12-15") },
        { dates: both },
      ),
    ).toEqual({ mast: { [starts.id]: "2026-12-18", [ends.id]: "2026-12-20" } });
  });

  test("never to an earlier day, and not for one that ends no later", () => {
    const rows = { hull: on("2026-12-14"), mast: on("2026-12-14") };
    expect(along(rows, { mast: ["hull"] }, { hull: on("2026-12-15") })).toEqual({});
    expect(along(rows, { mast: ["hull"] }, { hull: on("2026-12-14") })).toEqual({});
    // One that had no day is news.
    expect(along(rows, { mast: ["hull"] }, { hull: on(null) })).toEqual({ mast: "2026-12-15" });
  });

  test("by the last of those they wait for, once all of these have moved", () => {
    expect(
      along(
        {
          hull: on("2026-12-20"),
          mast: on("2026-12-15"),
          rudder: on("2026-12-15/2026-12-17"),
          launch: on("2026-12-18"),
        },
        { mast: ["hull"], rudder: ["hull"], launch: ["mast", "rudder"] },
        { hull: on("2026-12-14") },
      ),
    ).toEqual({ mast: "2026-12-21", rudder: "2026-12-21/2026-12-23", launch: "2026-12-24" });
  });

  test("but none that got its own day in the same act, is done or has no day", () => {
    const rows = {
      hull: on("2026-12-20"),
      mast: on("2026-12-15"),
      sails: on("2026-12-15"),
      rudder: on(null),
      launch: on("2026-12-16"),
    };
    const links = { mast: ["hull"], sails: ["hull"], rudder: ["hull"], launch: ["sails"] };
    expect(
      along(rows, links, { hull: on("2026-12-14"), mast: on("2026-12-15") }, { done: ["sails"] }),
    ).toEqual({});
  });

  test("once each where they wait for each other in a circle", () => {
    expect(
      along(
        { hull: on("2026-12-20"), mast: on("2026-12-15"), sails: on("2026-12-16") },
        { mast: ["hull", "sails"], sails: ["mast"] },
        { hull: on("2026-12-14") },
      ),
    ).toEqual({ mast: "2026-12-21", sails: "2026-12-22" });
  });
});

test("a row waits for another one through those in between, also around a circle", () => {
  const links: Record<string, string[]> = { launch: ["sails"], sails: ["mast"], mast: ["launch"] };
  const itsOf = (id: string) => links[id] ?? [];
  expect(waitsThrough("launch", "mast", itsOf)).toBe(true);
  expect(waitsThrough("launch", "hull", itsOf)).toBe(false);
});
