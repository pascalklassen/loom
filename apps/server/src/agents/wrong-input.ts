// What is wrong with a call of one of Loom's own tools, in words by which an agent can
// put it right at once: a parameter that isn't there is answered with those that are.

import { loomToolInputs, type LoomToolName } from "@loom/contract";
import { z } from "zod";

type JsonSchema = z.core.JSONSchema.JSONSchema;

/** A tool's input as JSON Schema, which is how an agent is told of it. */
export const inputAsJson = (input: z.ZodType): JsonSchema =>
  z.toJSONSchema(input, { io: "input", target: "draft-7" }) as JsonSchema;

/** A line or two for each thing that is wrong. */
export function whatIsWrong(error: z.core.$ZodError, input: z.ZodType): string {
  return error.issues.flatMap((issue) => linesOf(issue, [], input)).join("\n");
}

/** Whether all that is wrong is the type of the whole. */
const isOfAnotherType = ([first, ...others]: z.core.$ZodIssue[]): boolean =>
  first?.code === "invalid_type" && first.path.length === 0 && others.length === 0;

function linesOf(issue: z.core.$ZodIssue, above: PropertyKey[], input: z.ZodType): string[] {
  const path = [...above, ...issue.path];
  if (issue.code === "invalid_union") {
    // The one it comes closest to. Where each wants another type, that says it best.
    const [closest] = issue.errors
      .filter((issues) => !isOfAnotherType(issues))
      .toSorted((a, b) => a.length - b.length);
    if (closest) return closest.flatMap((each) => linesOf(each, path, input));
    const types = issue.errors.flatMap((issues) =>
      issues.flatMap((each) => (each.code === "invalid_type" ? each.expected : [])),
    );
    return [said(types.length > 0 ? `This needs a ${types.join(" or ")}` : issue.message, path)];
  }
  if (issue.code !== "unrecognized_keys") return [said(issue.message, path)];
  const takes = Object.keys(schemaAt(inputAsJson(input), path)?.properties ?? {});
  const known = takes.length > 0 ? ` It takes: ${takes.join(", ")}.` : "";
  return issue.keys
    .slice(0, mostNamed)
    .map((key, at) =>
      said(
        `There is no parameter \`${key.slice(0, longestNamed)}\` here${elsewhere(key)}.${at === 0 ? known : ""}`,
        path,
      ),
    );
}

const mostNamed = 10;
const longestNamed = 60;

const said = (words: string, path: readonly PropertyKey[]): string =>
  `- ${path.length > 0 ? `${asPath(path)}: ` : ""}${words}`;

/** "views[0].filters[1]" */
const asPath = (path: readonly PropertyKey[]): string =>
  path
    .map((key, at) =>
      typeof key === "number" ? `[${key}]` : `${at > 0 ? "." : ""}${String(key).slice(0, 200)}`,
    )
    .join("");

/** What belongs at a place of an input; of a choice, the first that has the place. */
function schemaAt(schema: JsonSchema | undefined, path: readonly PropertyKey[]) {
  let at = schema;
  for (const key of path) {
    const among = [at, ...(at?.anyOf ?? [])] as (JsonSchema | undefined)[];
    at =
      typeof key === "number"
        ? (among.find((each) => each?.items)?.items as JsonSchema | undefined)
        : (among.find((each) => each?.properties?.[String(key)])?.properties?.[String(key)] as
            | JsonSchema
            | undefined);
  }
  return at?.properties
    ? at
    : (at?.anyOf as JsonSchema[] | undefined)?.find((each) => each.properties);
}

/** Where Loom's tools take each parameter: "`views` of change_database". */
let places: Map<string, Set<string>> | undefined;

/** Where a parameter belongs that isn't one here; "" for a word no tool knows, or one that many do. */
function elsewhere(key: string): string {
  if (!places) {
    places = new Map();
    for (const name of Object.keys(loomToolInputs) as LoomToolName[]) {
      gather(places, inputAsJson(loomToolInputs[name]), name, []);
    }
  }
  const found = [...(places.get(key) ?? [])];
  return found.length > 0 && found.length <= 3
    ? `, but there is one in ${found.join(" and ")}`
    : "";
}

function gather(
  into: Map<string, Set<string>>,
  schema: JsonSchema,
  tool: LoomToolName,
  within: readonly string[],
): void {
  for (const [key, each] of Object.entries(schema.properties ?? {})) {
    const place = within.length > 0 ? `\`${within.join(".")}\` of ${tool}` : tool;
    into.set(key, (into.get(key) ?? new Set()).add(place));
    gather(into, each as JsonSchema, tool, [...within, key]);
  }
  for (const each of [schema.items, ...(schema.anyOf ?? [])]) {
    if (each && typeof each === "object") gather(into, each as JsonSchema, tool, within);
  }
}
