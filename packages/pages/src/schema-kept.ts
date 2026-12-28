// A format's schema as JSON. It is kept beside the Pages, so that a build with a
// newer format can still take apart, and carry along, the changes made in the
// older one, whose blocks its own code no longer knows.

import { Schema, type AttributeSpec, type MarkSpec, type NodeSpec } from "@tiptap/pm/model";

/** What says which content fits and how long it is; how it is drawn and read isn't kept. */
const nodeParts = ["content", "marks", "group", "inline", "atom", "code", "defining", "isolating"];
const markParts = ["excludes", "group", "inclusive"];

export interface KeptSchema {
  nodes: Record<string, NodeSpec>;
  marks: Record<string, MarkSpec>;
}

const kept = (spec: NodeSpec | MarkSpec, parts: readonly string[]) => ({
  ...Object.fromEntries(parts.flatMap((part) => (part in spec ? [[part, spec[part]]] : []))),
  ...(spec.attrs ? { attrs: Object.fromEntries(attributesOf(spec.attrs)) } : {}),
});
const attributesOf = (attrs: Record<string, AttributeSpec>): [string, AttributeSpec][] =>
  Object.entries(attrs).map(([name, spec]) => [
    name,
    // JSON has no `undefined`: without a default the attribute would be required.
    "default" in spec ? { default: spec.default ?? null } : {},
  ]);

export function schemaToKeep({ nodes, marks }: Schema): KeptSchema {
  return {
    nodes: Object.fromEntries(
      Object.values(nodes).map(({ name, spec }) => [name, kept(spec, nodeParts)]),
    ),
    marks: Object.fromEntries(
      Object.values(marks).map(({ name, spec }) => [name, kept(spec, markParts)]),
    ),
  };
}

export const schemaOf = (keptSchema: KeptSchema): Schema => new Schema(keptSchema);
