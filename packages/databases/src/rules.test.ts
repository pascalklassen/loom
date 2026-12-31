// What a rule sets in a row as one of its values becomes another: when it counts, when it
// doesn't, and how it is said.

import type { Property, RowValues, Rule } from "@loom/contract";
import { describe, expect, it, test } from "vitest";
import {
  anotherType,
  followingFrom,
  pressOf,
  rulesInWords,
  ruleTrouble,
  setsPutRight,
  tidyRules,
} from "./index.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: `${id[0]!.toUpperCase()}${id.slice(1)}`,
  type,
  deleted: false,
  ...more,
});
const option = (id: string, part?: "todo" | "done", deleted = false) => ({
  id,
  position: 0,
  name: `${id[0]!.toUpperCase()}${id.slice(1)}`,
  deleted,
  ...(part ? { part } : {}),
});
const today = "2027-01-10";
const finished = property("finished", "date");
const who = property("who", "text");
const paid = property("paid", "checkbox");
const stateWith = (...rules: Rule[]) =>
  property("state", "status", {
    options: [option("open", "todo"), option("done", "done"), option("gone", "done", true)],
    rules,
  });
const toToday = { property: "finished", to: { today: true } } as const;
const state = stateWith(
  { becomes: "done", sets: [toToday, { property: "who", to: "Kim" }] },
  { becomes: "open", sets: [{ property: "finished", to: null }] },
);
const all = [state, finished, who, paid];

/** What follows once a row that held `before` was given `values`. */
const after = (before: RowValues, values: RowValues, properties = all, isNew = false) =>
  followingFrom(
    { properties },
    {
      held: { ...before, ...values },
      given: Object.keys(values),
      changed: Object.keys(values).filter((id) => values[id] !== before[id]),
      today,
      isNew,
    },
  );

test("a rule counts days from today, and adds to a number", () => {
  const times = property("times", "number");
  const again = stateWith({
    becomes: "done",
    sets: [
      { property: "finished", to: { today: true, plus: 7 } },
      { property: "times", to: { add: 1 } },
    ],
  });
  const properties = [again, finished, times];
  const done = { state: "done" };
  expect(after({ state: "open", times: 2 }, done, properties)).toEqual({
    finished: "2027-01-17",
    times: 3,
  });
  expect(after({}, done, properties, true)).toEqual({ finished: "2027-01-17", times: 1 });
  expect(rulesInWords(again, properties)).toBe(
    "when it becomes Done, sets Finished to 7 days from then and Times to 1 more",
  );
});

describe("a rule", () => {
  it("sets what it says as the value is given, and another as the next one is", () => {
    const set = after({ state: "open" }, { state: "done" });
    expect(set).toEqual({ finished: today, who: "Kim" });
    expect(after({ state: "done", finished: today, who: "Kim" }, { state: "open" })).toEqual({
      finished: null,
    });
  });
  it("sets nothing where the value was there already, or is of no rule", () => {
    expect(after({ state: "done" }, { state: "done" })).toEqual({});
    expect(after({ state: "open" }, { who: "Robin" })).toEqual({});
  });
  it("leaves what someone gives in the same change, and what is that already", () => {
    expect(after({ state: "open" }, { state: "done", finished: "2027-01-02" })).toEqual({
      who: "Kim",
    });
    expect(after({ state: "open", who: "Kim" }, { state: "done" })).toEqual({ finished: today });
  });
  it("counts for a new row, but not over what its Template says", () => {
    expect(after({}, { state: "done" }, all, true)).toEqual({ finished: today, who: "Kim" });
    expect(after({ who: "Robin" }, { state: "done" }, all, true)).toEqual({ finished: today });
  });
  it("skips what was deleted", () => {
    const gone = [state, { ...finished, deleted: true }, who];
    expect(after({ state: "open" }, { state: "done" }, gone)).toEqual({ who: "Kim" });
  });
  it("is of a Checkbox for ticked and for not", () => {
    const tick = property("paid", "checkbox", {
      rules: [
        { becomes: true, sets: [toToday] },
        { becomes: false, sets: [{ property: "finished", to: null }] },
      ],
    });
    const rows = [tick, finished];
    expect(after({}, { paid: true }, rows)).toEqual({ finished: today });
    const unticked = { held: { finished: today }, given: ["paid"], changed: ["paid"], today };
    expect(followingFrom({ properties: rows }, unticked)).toEqual({ finished: null });
  });
  it("leads to another, and those that lead to each other come to an end", () => {
    const one = property("one", "checkbox", {
      rules: [{ becomes: true, sets: [{ property: "two", to: true }] }],
    });
    const two = property("two", "checkbox", {
      rules: [{ becomes: true, sets: [toToday, { property: "one", to: false }] }],
    });
    expect(after({}, { one: true }, [one, two, finished])).toEqual({ two: true, finished: today });
  });
  it("brings along a Date that goes by what it set", () => {
    const seen = property("seen", "date", { todayWhen: { made: false, changed: ["who"] } });
    expect(after({ state: "open" }, { state: "done" }, [...all, seen])).toMatchObject({
      who: "Kim",
      seen: today,
    });
  });
  it("counts for a Button's press too", () => {
    const button = property("ready", "button", { sets: [{ property: "state", to: "done" }] });
    const around = { values: { state: "open" }, today, homeOf: () => null };
    expect(pressOf({ properties: [...all, button] }, button, around)).toEqual({
      is: "ready",
      values: { state: "done", finished: today, who: "Kim" },
    });
  });
});

const trouble = (rule: Rule, of: Property = state) => ruleTrouble({ properties: all }, of, rule);
test("why one can't be", () => {
  expect(trouble({ becomes: "done", sets: [toToday] })).toBeNull();
  // It is skipped while its value is in the Trash.
  expect(trouble({ becomes: "gone", sets: [] })).toBeNull();
  expect(trouble({ becomes: "nothing", sets: [] })).toBe("State has no such value.");
  expect(trouble({ becomes: true, sets: [] })).toBe("State has no such value.");
  expect(trouble({ becomes: true, sets: [] }, who)).toContain("Only a Status, a Choice");
  expect(trouble({ becomes: "done", sets: [{ property: "state", to: "open" }] })).toBe(
    "State can't set itself.",
  );
  expect(trouble({ becomes: "done", sets: [toToday, toToday] })).toContain("only once");
  expect(trouble({ becomes: "done", sets: [{ property: "paid", to: "Kim" }] })).not.toBeNull();
});

test("in words, without what is skipped", () => {
  expect(rulesInWords(state, all)).toBe(
    "when it becomes Done, sets Finished to today and Who to Kim; when it becomes Open, sets Finished to nothing",
  );
  expect(rulesInWords(stateWith({ becomes: "gone", sets: [toToday] }), all)).toBe("");
  expect(tidyRules([...state.rules!, { becomes: "done", sets: [] }])).toEqual(state.rules);
});

test("they stay as a Status becomes a Choice, and what they set becomes another type along", () => {
  const { id: _, position: _p, name: _n, deleted: _d, ...kind } = state;
  expect(anotherType(kind, "choice", [], () => "new").rules).toEqual(state.rules);
  expect(anotherType(kind, "tags", [], () => "new").rules).toBeUndefined();
  const rule = { becomes: "done", sets: [{ property: "who", to: "12" }] };
  const [right] = setsPutRight(
    [stateWith(rule), who],
    "who",
    { from: { type: "text" }, to: { type: "number" } },
    today,
  );
  expect(right).toEqual({
    id: "state",
    field: "rules",
    to: [{ becomes: "done", sets: [{ property: "who", to: 12 }] }],
  });
});
