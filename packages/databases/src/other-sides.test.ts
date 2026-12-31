// The other side of a link: what its rows show, and what is given to the rows that link.

import type { Property, RowValues } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { linksThrough, workedOut, type NamedDatabase } from "./index.ts";
import { momentAt, untouched } from "./testing/untouched.ts";

const property = (id: string, type: Property["type"], more: Partial<Property> = {}): Property => ({
  id,
  position: 0,
  name: id,
  type,
  deleted: false,
  ...more,
});
const topic = property("topic", "pages", { linksTo: "topics" });
const notes = property("notes", "pages", { linksTo: "notes", mirrors: "topic" });
const count = property("count", "formula", { formula: "COUNTA({property:notes})" });

const held: Record<string, RowValues> = {
  one: { topic: ["light"] },
  two: { topic: ["light", "wind"] },
  template: { topic: ["light"] },
};
const pageIn = (parentId: string) => (id: string) => ({ id, title: id, parentId, ...untouched });

function topics({
  link = topic,
  isThere,
  sees,
  ...more
}: {
  link?: Property;
  isThere?: (id: string) => boolean;
  sees?: (id: string) => boolean;
} & Partial<NamedDatabase> = {}) {
  return workedOut({
    id: "topics",
    name: "Topics",
    setup: { properties: [notes, count] },
    others: [{ id: "notes", name: "Notes", properties: [link], ...more }],
    valuesOf: (row) => held[row] ?? {},
    pages: () => [
      ...["light", "wind", "rain"].map(pageIn("topics")),
      ...["one", "two"].map(pageIn("notes")),
      { ...pageIn("notes")("template"), template: "template" },
    ],
    today: "2026-12-31",
    momentAt,
    isThere,
    sees,
  });
}

describe("what it shows", () => {
  test("the rows that link here, without a Template", () => {
    const { valuesOf } = topics();
    expect(valuesOf("light")["notes"]).toEqual(["one", "two"]);
    expect(valuesOf("wind")["notes"]).toEqual(["two"]);
    expect(valuesOf("rain")["notes"]).toBeUndefined();
    expect(valuesOf("light")["count"]).toBe(2);
  });

  test("nothing yet while those rows aren't known", () => {
    const { valuesOf, waits, failureOf } = topics({ isThere: (id) => id === "topics" });
    expect(valuesOf("light")["notes"]).toBeUndefined();
    expect(waits("notes")).toBe(true);
    expect(failureOf("light", "notes")).toMatchObject({ waits: true });
  });

  test("not to whoever doesn't see them", () => {
    const { failureOf } = topics({ sees: (id) => id !== "notes" && id !== "one" });
    expect(failureOf("light", "notes")).toMatchObject({ hidden: true });
    // Nor that there are none.
    expect(failureOf("rain", "notes")).toMatchObject({ hidden: true });
  });

  test.each([
    ["the link is in the Trash", { link: { ...topic, deleted: true } }],
    ["its Database is", { deleted: true }],
    ["the link leads elsewhere", { link: { ...topic, linksTo: "others" } }],
  ])("nothing once %s, and doesn't wait for it", (_, more) => {
    const { valuesOf, waits } = topics({ ...more, isThere: (id) => id === "topics" });
    expect(valuesOf("light")["notes"]).toBeUndefined();
    expect(waits("notes")).toBe(false);
  });
});

const through = (link: Property, before: string[], now: string[]) =>
  linksThrough(link, "light", {
    before,
    now,
    linksOf: (row) => (held[row]?.["topic"] as string[] | undefined) ?? [],
  });

describe("what the rows that link get", () => {
  test("one that comes keeps what it had, and one that goes loses only this", () => {
    expect(through(topic, ["one", "two"], ["two", "three"])).toEqual([
      { page: "three", values: { topic: ["light"] } },
      { page: "one", values: { topic: null } },
    ]);
    expect(through(topic, ["one", "two"], ["one"])).toEqual([
      { page: "two", values: { topic: ["wind"] } },
    ]);
  });

  test("one that links to one Page at most leaves the one it had", () => {
    expect(through({ ...topic, single: true }, [], ["two"])).toEqual([
      { page: "two", values: { topic: ["light"] } },
    ]);
  });

  test("the same again changes nothing", () => {
    expect(through(topic, ["one", "two"], ["two", "one"])).toEqual([]);
  });
});
