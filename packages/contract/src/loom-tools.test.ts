import { describe, expect, test } from "vitest";
import { z } from "zod";
import { loomToolAsked, loomToolInputs, type LoomToolName } from "./loom-tools.ts";

type JsonSchema = z.core.JSONSchema.JSONSchema;

/** The places in an input that would take a word they don't know, and say nothing. */
function openPlaces(schema: JsonSchema, at: string): string[] {
  const inside = [
    ...Object.entries(schema.properties ?? {}),
    ...[schema.items, ...(schema.anyOf ?? [])].map((each) => ["", each] as const),
  ].flatMap(([key, each]) =>
    each && typeof each === "object" ? openPlaces(each as JsonSchema, `${at}.${key}`) : [],
  );
  return schema.properties && schema.additionalProperties !== false ? [at, ...inside] : inside;
}

test.each(Object.keys(loomToolInputs) as LoomToolName[])(
  "%s takes only what it knows, however deep",
  (name) => {
    expect(openPlaces(z.toJSONSchema(loomToolInputs[name], { io: "input" }), name)).toEqual([]);
  },
);

describe("what a call in a chat asked for", () => {
  test("is read without the words this Loom doesn't know", () => {
    const input = {
      database: "/pages/1",
      totals: true,
      views: [{ view: "All", filter: "none" }, { name: "New" }],
    };
    expect(loomToolAsked("change_database", input)).toEqual({
      database: "/pages/1",
      views: [{ view: "All" }, { name: "New" }],
    });
    expect(input).toHaveProperty("totals");
  });

  test("is nothing where the rest doesn't fit either", () => {
    expect(loomToolAsked("edit", { edits: [{ page: 7, titel: "A" }] })).toBeUndefined();
    expect(loomToolAsked("edit", "a page")).toBeUndefined();
  });
});
