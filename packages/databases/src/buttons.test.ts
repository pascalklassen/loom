// What a Button does to its row: what is ready, done or skipped, and in which words.

import type { ButtonSet, Option, Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import {
  setsPutRight,
  emptyButton,
  isAskable,
  isSortable,
  kindTrouble,
  newSet,
  pressOf,
  setInWords,
  setsInWords,
  setsOf,
  setTrouble,
} from "./index.ts";

const today = "2026-12-15";
const option = (id: string, name: string, more: Partial<Option> = {}): Option => ({
  id,
  position: 0,
  name,
  deleted: false,
  ...more,
});
const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const status = property("status", "status", {
  options: [option("todo", "To do", { part: "todo" }), option("done", "Done", { part: "done" })],
});
const watered = property("watered", "date");
const amount = property("amount", "number");
const dry = property("dry", "checkbox");
const needs = property("needs", "tags", {
  options: [option("can", "Can"), option("hose", "Hose")],
});
const bed = property("bed", "pages", { linksTo: "beds" });
const total = property("total", "formula", { formula: "1" });
const all = [status, watered, amount, dry, needs, bed, total];
const now = { today: true } as const;
const inAWeek = { today: true, plus: 7 } as const;
const ready = (values: RowValues) => ({ is: "ready", values }) as const;

const homes: Record<string, string> = { rose: "beds", herb: "beds", letter: "elsewhere" };
const homeOf = (id: string) => homes[id];
const buttonOf = (...sets: [Property, ButtonSet["to"]][]) =>
  property("press", "button", { sets: sets.map(([{ id }, to]) => ({ property: id, to })) });
const press = (button: Property, values: RowValues, properties = all) =>
  pressOf({ properties: [...properties, button] }, button, { values, today, homeOf });

const waters = buttonOf([watered, now], [status, "done"]);

describe("a press", () => {
  test.each<[string, Property, RowValues, ReturnType<typeof press>]>([
    [
      "sets all that is another",
      waters,
      { status: "todo" },
      { is: "ready", values: { watered: today, status: "done" } },
    ],
    [
      "leaves out what the row holds",
      waters,
      { status: "done" },
      { is: "ready", values: { watered: today } },
    ],
    [
      "puts in today while anything else is missing",
      waters,
      { status: "todo", watered: "2026-12-01" },
      { is: "ready", values: { watered: today, status: "done" } },
    ],
    [
      "is done on any other day too",
      waters,
      { status: "done", watered: "2026-12-01" },
      { is: "done" },
    ],
    [
      "asks for a set day itself",
      buttonOf([watered, "2026-12-24"]),
      { watered: today },
      { is: "ready", values: { watered: "2026-12-24" } },
    ],
    [
      "empties",
      buttonOf([amount, null], [dry, null]),
      { amount: 0, dry: true },
      { is: "ready", values: { amount: null, dry: null } },
    ],
    ["has nothing to empty", buttonOf([amount, null], [dry, false]), {}, { is: "done" }],
    ["ticks", buttonOf([dry, true]), {}, { is: "ready", values: { dry: true } }],
    [
      "asks for no order of Tags",
      buttonOf([needs, ["hose", "can"]]),
      { needs: ["can", "hose"] },
      { is: "done" },
    ],
    ["is empty without anything to set", buttonOf(), {}, { is: "empty" }],
    [
      "puts in a day so many days on, over the one from last time",
      buttonOf([watered, inAWeek]),
      { watered: "2026-12-15" },
      { is: "ready", values: { watered: "2026-12-22" } },
    ],
    [
      "leaves such a day its time and its length",
      buttonOf([watered, inAWeek]),
      { watered: "2026-12-10T14:30/2026-12-11T09:00 -30m" },
      { is: "ready", values: { watered: "2026-12-22T14:30/2026-12-23T09:00 -30m" } },
    ],
    [
      "is done once the row is on such a day",
      buttonOf([watered, inAWeek]),
      { watered: "2026-12-22T14:30" },
      { is: "done" },
    ],
    [
      "counts back too",
      buttonOf([watered, { today: true, plus: -1 }]),
      {},
      { is: "ready", values: { watered: "2026-12-14" } },
    ],
    ["adds one", buttonOf([amount, { add: 1 }]), { amount: 2 }, ready({ amount: 3 })],
    ["begins at nothing", buttonOf([amount, { add: -1 }]), {}, ready({ amount: -1 })],
    ["adds up exactly", buttonOf([amount, { add: 0.2 }]), { amount: 0.1 }, ready({ amount: 0.3 })],
    [
      "is never done while it adds something",
      buttonOf([dry, true], [amount, { add: 1 }]),
      { dry: true, amount: 1 },
      ready({ amount: 2 }),
    ],
  ])("%s", (_, button, values, expected) => {
    expect(press(button, values)).toEqual(expected);
  });

  test("what was deleted is skipped, and the rest is set", () => {
    const left = all.map((each) => (each === watered ? { ...each, deleted: true } : each));
    expect(press(waters, { status: "todo" }, left)).toEqual({
      is: "ready",
      values: { status: "done" },
    });
    expect(press(waters, { status: "done" }, left)).toEqual({ is: "done" });
    expect(press(waters, {}, [amount])).toEqual({ is: "empty" });
  });
});

const gone = (of: Property, id: string): Property => ({
  ...of,
  options: of.options!.map((each) => (each.id === id ? { ...each, deleted: true } : each)),
});
test.each<[string, Property | null, Property, ButtonSet["to"], [unknown, string | null]]>([
  ["one that counts", status, status, "done", ["done", null]],
  [
    "one in the Trash",
    { ...watered, deleted: true },
    watered,
    now,
    [undefined, "was deleted, so this is skipped"],
  ],
  ["one gone for good", null, watered, now, [undefined, "was deleted, so this is skipped"]],
  [
    "a value that was deleted",
    gone(status, "done"),
    status,
    "done",
    [undefined, "is to be “Done”, which was deleted, so this is skipped"],
  ],
  [
    "one Tag of two",
    gone(needs, "can"),
    needs,
    ["can", "hose"],
    [["hose"], "is to be “Can”, which was deleted, so that part is skipped"],
  ],
  [
    "a Page that is gone or elsewhere",
    bed,
    bed,
    ["letter", "nowhere", "rose"],
    [["rose"], "is to be 2 Pages, which were deleted, so that part is skipped"],
  ],
  ["only one Page now", { ...bed, single: true }, bed, ["rose", "herb"], [["rose"], null]],
  [
    "another type",
    { ...watered, type: "text" },
    watered,
    now,
    [undefined, "is of another type now, so this is skipped"],
  ],
  [
    "a Number that is a Text now",
    { ...amount, type: "text" },
    amount,
    { add: 1 },
    [undefined, "is of another type now, so this is skipped"],
  ],
  [
    "a Choice that is a Status now",
    status,
    status,
    null,
    [undefined, "always has a value, so this is skipped"],
  ],
])("what a line of it counts for: %s", (_, is, named, to, [counts, skipped]) => {
  const [line] = setsOf({ properties: is ? [is] : [] }, buttonOf([named, to]), homeOf);
  expect([line!.to, line!.skipped]).toEqual([counts, skipped]);
});

test("why there is nothing to press", () => {
  expect(emptyButton(buttonOf())).toBe("It sets nothing yet.");
  expect(emptyButton(waters)).toBe("All that it set was deleted.");
});

test.each<[Property, ButtonSet["to"]]>([
  [watered, now],
  [dry, true],
  [status, "done"],
  [amount, null],
  [needs, null],
])("what a new line starts with", (of, to) => {
  expect(newSet(of)).toEqual({ property: of.id, to });
});

test.each<[Property | string, ButtonSet["to"], string | null]>([
  [status, "done", null],
  [amount, 3, null],
  [amount, null, null],
  [dry, false, null],
  [watered, now, null],
  [amount, "three", "Amount can't hold that."],
  [amount, now, "Amount can't hold that."],
  [watered, inAWeek, null],
  [amount, { add: 1 }, null],
  [amount, inAWeek, "Amount can't hold that."],
  [watered, { add: 1 }, "Watered can't hold that."],
  [status, null, "Status always has a value."],
  [total, 3, "A Button can't set Total, which holds no value of its own."],
  [waters, true, "A Button can't set Press, which holds no value of its own."],
  ["none", 3, "There's no such Property in this Database anymore."],
])("what it can be set up to set", (of, to, trouble) => {
  const id = typeof of === "string" ? of : of.id;
  expect(setTrouble({ properties: [...all, waters] }, { property: id, to })).toBe(trouble);
});

const titleOf = (id: string) => `the ${id}`;
test("what it sets, in words", () => {
  const words = (
    [
      [status, "done"],
      [watered, now],
      [watered, today],
      [amount, null],
      [dry, null],
      [bed, ["rose"]],
    ] as [Property, ButtonSet["to"]][]
  ).map(([of, to]) => setInWords(of, to, { today, titleOf }));
  expect(setsInWords(words)).toBe(
    "Status to Done, Watered to the day it is pressed, Watered to today, Amount to nothing, Dry to No and Bed to the rose",
  );
});

test.each<[Property, ButtonSet["to"], string]>([
  [watered, inAWeek, "Watered to 7 days after it is pressed"],
  [watered, { today: true, plus: -1 }, "Watered to 1 day before it is pressed"],
  [amount, { add: 1 }, "Amount to 1 more"],
  [amount, { add: -2.5 }, "Amount to 2.5 less"],
])("what is worked out as it is pressed, in words", (of, to, words) => {
  expect(setInWords(of, to)).toBe(words);
});

test("it follows a Property that becomes another type", () => {
  const button = buttonOf([amount, 3], [watered, now]);
  const from = { type: "number" } as const;
  const put = (to: Property["type"]) =>
    setsPutRight([amount, watered, button], amount.id, { from, to: { type: to } }, today);
  expect(put("text")).toEqual([
    {
      id: button.id,
      field: "sets",
      to: [
        { property: amount.id, to: "3" },
        { property: watered.id, to: now },
      ],
    },
  ]);
  // What has no place there stays, and is skipped.
  expect(put("date")).toEqual([]);
});

test("nothing becomes a Button, asks for one or sorts by one", () => {
  expect(kindTrouble(amount, "button", all)).not.toBeNull();
  expect(kindTrouble(waters, "text", all)).not.toBeNull();
  expect([isAskable(waters), isSortable(waters)]).toEqual([false, false]);
});
