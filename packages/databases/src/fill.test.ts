import type { Option, Property, PropertyType } from "@loom/contract";
import { expect, test } from "vitest";
import {
  anotherType,
  filledIn,
  heldInWords,
  formulasAmong,
  kindOf,
  takesFill,
  valueAnswered,
} from "./index.ts";

const today = "2026-07-06";
const option = (name: string, position: number): Option => ({
  id: `0000000${position}-0000-4000-8000-000000000000`,
  position,
  name,
  deleted: false,
});
const options = [option("Garden", 1), option("House", 2), { ...option("Old", 3), deleted: true }];
const of = (type: PropertyType, more: Partial<Property> = {}): Property => ({
  id: "a0000000-0000-4000-8000-000000000000",
  position: 0,
  name: "Kind",
  type,
  deleted: false,
  ...more,
});

const can = (type: PropertyType) => takesFill({ type });
const said = (property: Property) => heldInWords(property, () => "", formulasAmong([]), [property]);

test("an answer becomes the value it names, and nothing where it doesn't fit", () => {
  const answered = (type: PropertyType, answer: unknown) =>
    valueAnswered(of(type, { options }), answer, today);
  expect(answered("text", " Two\nlines ")).toBe("Two lines");
  expect(answered("text", 12)).toBe("12");
  expect(answered("text", null)).toBeNull();
  expect(answered("text", { a: 1 })).toBeNull();
  expect(answered("number", 0.15)).toBe(0.15);
  expect(answered("number", "many")).toBeNull();
  expect(answered("date", "2026-12-28T14:30")).toBe("2026-12-28T14:30");
  expect(answered("date", "someday")).toBeNull();
  expect(answered("web", "example.com/beans")).toBe("https://example.com/beans");
  expect(answered("web", "javascript:alert(1)")).toBeNull();
  // Claude makes no new values, and one that was deleted isn't there.
  expect(answered("choice", "garden")).toBe(options[0]!.id);
  expect(answered("choice", "Shed")).toBeNull();
  expect(answered("choice", "Old")).toBeNull();
  expect(answered("tags", ["House", "Shed", "Garden"])).toEqual([options[1]!.id, options[0]!.id]);
  expect(answered("tags", [])).toBeNull();
});

test("what a text can say can be filled in, and stays so as another type that can", () => {
  expect((["text", "number", "date", "web", "choice", "tags"] as const).every(can)).toBe(true);
  const cannot = ["checkbox", "status", "pages", "files", "formula", "button", "created"] as const;
  expect(cannot.some(can)).toBe(false);

  const text = of("text", { fill: { ask: "The shop" } });
  const as = (type: PropertyType) =>
    anotherType(kindOf(text), type, [], () => crypto.randomUUID()).fill;
  expect(as("choice")).toEqual({ ask: "The shop" });
  expect(as("number")).toEqual({ ask: "The shop" });
  expect(as("checkbox")).toBeUndefined();
  expect(filledIn({ properties: [text, { ...text, deleted: true }, of("text")] })).toEqual([text]);
});

test("an old Version says what Claude fills in", () => {
  expect(said(of("text", { fill: { ask: "" } }))).toBe("Claude fills it in");
  expect(said(of("choice", { options, fill: { ask: "Where" } }))).toBe(
    "Garden, House; Claude fills it in: “Where”",
  );
});
