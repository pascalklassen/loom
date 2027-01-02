// What an agent is told of a tool's input. What the contract leaves to a guide (`inGuide`) is
// told by the names of its parts alone, as every chat pays for all that is told from the
// start; the guide has the rest, in words made from the same schema. Nothing is checked by
// this: a call is held to all of its input (`callTool`).

import type { LoomGuide } from "@loom/contract";
import type { z } from "zod";
import { inputAsJson } from "./wrong-input.ts";

type Json = z.core.JSONSchema.JSONSchema & { guide?: LoomGuide };

/** A tool's input as JSON Schema, without what its guides say. */
export const inputAsTold = (input: z.ZodType): Json => shortened(inputAsJson(input));

const isSchema = (value: unknown): value is Json => typeof value === "object" && value !== null;

function shortened(schema: Json): Json {
  const { guide, ...kept } = schema;
  // A call that is too long is told so, and a day is one by its `format`.
  delete kept.pattern;
  delete kept.maxLength;
  if (kept.maximum === Number.MAX_SAFE_INTEGER) delete kept.maximum;
  if (kept.minimum === Number.MIN_SAFE_INTEGER) delete kept.minimum;
  if (guide) {
    const takes = Object.keys(partsOf(schema)).join(", ");
    const said = [
      schema.description,
      `Takes ${takes}. Before you first use it, read the guide “${guide}”: read({ "guide": "${guide}" }).`,
    ];
    const type = schema.anyOf?.some((each) => isSchema(each) && each.type === "null")
      ? { type: ["object", "null"] }
      : { type: "object" };
    return { ...type, description: said.filter(Boolean).join(" ") } as Json;
  }
  const each = (value: unknown) => (isSchema(value) ? shortened(value) : value);
  return {
    ...kept,
    ...(kept.properties && {
      properties: Object.fromEntries(
        Object.entries(kept.properties).map(([name, value]) => [name, each(value)]),
      ),
    }),
    ...(kept.items !== undefined && { items: each(kept.items) }),
    ...(kept.anyOf && { anyOf: kept.anyOf.map(each) }),
  } as Json;
}

/** The fields of an object, also of one that may be null. */
const partsOf = (schema: Json): Record<string, Json> =>
  (schema.properties ??
    schema.anyOf?.find((each): each is Json => isSchema(each) && Boolean(each.properties))
      ?.properties ??
    {}) as Record<string, Json>;

/**
 * An input in words, a line for each field, those within it under it. What was said before
 * with the same words is only named again.
 */
export function inputInWords(input: z.ZodType): string {
  const said = new Map<string, string>();
  const field = (name: string, of: Json, isNeeded: boolean, at: string, depth: number) => {
    const where = at ? `${at}.${name}` : name;
    const indent = "  ".repeat(depth);
    const first: string[] = [];
    const under: string[] = [];
    for (const [nth, inner] of objectsIn(of).entries()) {
      const key = JSON.stringify(inner.properties);
      const before = said.get(key);
      if (before) {
        first.push(` ${nth > 0 ? "Or its" : "Its"} parts are those of \`${before}\`.`);
        continue;
      }
      said.set(key, where);
      if (nth > 0) under.push(`${indent}  - or, in place of these:`);
      under.push(...linesOf(inner, where, depth + (nth > 0 ? 2 : 1)));
    }
    const words = of.description ? `: ${of.description}` : "";
    const kind = `${kindOf(of)}${isNeeded ? ", needed" : ""}`;
    return [`${indent}- ${name} (${kind})${words}${first.join("")}`, ...under];
  };
  const linesOf = (schema: Json, at: string, depth: number): string[] =>
    Object.entries(partsOf(schema)).flatMap(([name, of]) =>
      field(name, of, schema.required?.includes(name) ?? false, at, depth),
    );
  return linesOf(inputAsJson(input), "", 0).join("\n");
}

/** The objects whose parts a field takes: its own, those of a list, or of values by a name. */
function objectsIn(field: Json): Json[] {
  if (field.properties) return [field];
  return [field.items, field.additionalProperties, ...(field.anyOf ?? [])]
    .filter(isSchema)
    .flatMap(objectsIn);
}

/** "“red” | “blue”", "list of object". */
function kindOf(field: Json): string {
  if (field.enum) return field.enum.map((each) => JSON.stringify(each)).join(" | ");
  if (field.const !== undefined) return JSON.stringify(field.const);
  if (field.anyOf) {
    return [...new Set(field.anyOf.filter(isSchema).map((each) => kindOf(each)))].join(" | ");
  }
  if (field.type === "array") {
    const of = isSchema(field.items) ? kindOf(field.items) : "anything";
    return `list of ${of}${field.maxItems === undefined ? "" : `, ${field.maxItems} at most`}`;
  }
  if (isSchema(field.additionalProperties)) return `${kindOf(field.additionalProperties)} by name`;
  return String(field.type ?? "anything");
}
