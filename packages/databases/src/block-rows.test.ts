// What a Custom block is given of a View's rows, by names and in words.

import type { Property, RowValues } from "@loom/contract";
import { expect, test } from "vitest";
import { blockRows, namesKept } from "./index.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id[0]!.toUpperCase() + id.slice(1),
  type,
  deleted: false,
  ...more,
});
const option = (name: string, position: number, part?: "todo" | "done") => ({
  id: `${name}-id`,
  position,
  name,
  deleted: false,
  ...(part ? { part } : {}),
});
const properties = [
  property("state", "status", {
    options: [option("Done", 0, "done"), option("Open", 0, "todo")],
    was: ["Progress", "Due"],
  }),
  property("tags", "tags", { position: 1, options: [option("Oak", 1), option("Ash", 0)] }),
  property("cost", "number", { position: 2, look: "euro" }),
  property("due", "date", { position: 3 }),
  property("paid", "checkbox", { position: 4 }),
  property("plans", "pages", { position: 5 }),
  property("press", "button", { position: 6 }),
  property("old", "text", { position: 7, deleted: true }),
];
const held: Record<string, RowValues> = {
  one: {
    state: "Open-id",
    tags: ["Oak-id", "Ash-id"],
    cost: 1200,
    due: "2026-12-24",
    paid: true,
    plans: ["beds"],
    old: "gone",
  },
};
const given = blockRows({
  setup: { properties },
  rows: [
    { id: "one", title: "Mend the hull", icon: "⛵" },
    { id: "two", title: "", icon: ":ship/blue:" },
  ],
  valuesOf: (id) => held[id] ?? {},
  colourOf: (id) => (id === "one" ? "red" : null),
  titleOf: (id) => `Page ${id}`,
  today: "2026-12-20",
  mayChange: true,
  mayAdd: true,
});

test("a row has its values by names, to count with and in words", () => {
  const [one, two] = given.rows;
  expect(one).toMatchObject({ id: "one", title: "Mend the hull", icon: "⛵", color: "red" });
  expect(one!.values).toEqual({
    State: "Open",
    Tags: ["Ash", "Oak"],
    Cost: 1200,
    Due: "2026-12-24",
    Paid: true,
    Plans: ["Page beds"],
  });
  expect(one!.words).toMatchObject({ State: "Open", Tags: "Ash, Oak", Paid: "Yes" });
  expect(one!.links).toEqual({ Plans: ["beds"] });
  expect(one!.words["Cost"]).toContain("1,200");
  expect(two).toEqual({
    id: "two",
    title: "Untitled",
    icon: null,
    color: null,
    values: {},
    words: {},
    links: {},
  });
});

test("Properties come with what their values can be, without Buttons and deleted ones", () => {
  expect(Object.keys(given.properties)).toEqual(["State", "Tags", "Cost", "Due", "Paid", "Plans"]);
  expect(given.properties["State"]).toEqual({
    type: "status",
    options: [
      { name: "Open", part: "todo" },
      { name: "Done", part: "done" },
    ],
  });
  expect(given.properties["Tags"]!.options).toEqual([{ name: "Ash" }, { name: "Oak" }]);
});

test("a name from before leads on to the Property, unless another has it now", () => {
  expect(given.renamed).toEqual({ Progress: "State" });
  expect(namesKept({ name: "State", was: ["Progress"] }, "Stage")).toEqual(["State", "Progress"]);
  expect(namesKept({ name: "State", was: ["Progress"] }, "progress")).toEqual(["State"]);
  expect(namesKept({ name: "State" }, "state")).toBeUndefined();
});
