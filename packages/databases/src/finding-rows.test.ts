import type { Property, RowValues } from "@loom/contract";
import { expect, test } from "vitest";
import { hasTyped, textOfRow } from "./finding-rows.ts";

const property = (id: string, type: "text" | "number" | "date" | "web" | "pages" | "checkbox") =>
  ({ id, name: id, type, look: "plain", decimals: null, deleted: null }) as unknown as Property;
const properties = [
  property("Who", "text"),
  property("Due", "date"),
  property("Shop", "web"),
  property("Plans", "pages"),
  property("Paid", "checkbox"),
];
const as = {
  today: "2026-12-28",
  titleOf: (id: string) => (id === "p1" ? "The new pond" : ""),
};
const finds = (typed: string, title: string, values: RowValues) =>
  hasTyped(typed)(textOfRow({ title }, values, properties, as));

test.each([
  ["fence", "Mend the Fence", {}, true],
  ["fenc men", "Mend the fence", {}, true],
  ["zoe", "Mend the fence", { Who: "Zoë" }, true],
  ["zoe fence", "Mend the fence", { Who: "Zoë" }, true],
  ["zoe gate", "Mend the fence", { Who: "Zoë" }, false],
  ["pond", "Dig", { Plans: ["p1"] }, true],
  ["today", "Dig", { Due: "2026-12-28" }, true],
  ["https://www.a.b/c", "Dig", { Shop: "https://www.a.b/c" }, true],
  ["paid", "Dig", { Paid: true }, true],
  ["paid", "Dig", { Paid: false }, false],
  ["  ", "Dig", {}, true],
  // One of a Property that doesn't show.
  ["secret", "Dig", { hidden: "secret" }, false],
])("%j in %s %j", (typed, title, values, found) => {
  expect(finds(typed, title, values)).toBe(found);
});
