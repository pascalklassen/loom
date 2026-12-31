// A Date in the words of a line, with a reminder of its own if it has one. It holds the same
// value as a Date of a row (docs/adr/0018), so whoever draws it says "Today" on the day.

import { dateOf, spanOf } from "@loom/contract";
import { dateInWords } from "@loom/databases";
import { Node as Block } from "@tiptap/core";
import type { Node, Schema } from "@tiptap/pm/model";
import { syncedAround } from "./section-blocks.ts";

const name = "date";

/** What says in HTML that this is one. */
export const dateAttribute = "data-date";

const isWritten = (value: unknown): boolean => {
  const span = spanOf(value);
  return span !== null && dateOf(span) === value;
};

export const DateInText = Block.create({
  name,
  group: "inline",
  inline: true,
  atom: true,
  // The caret goes past it as past a letter, like a link of Loom's.
  selectable: false,
  addAttributes: () => ({
    value: {
      validate: (value: unknown) => {
        if (!isWritten(value)) throw new RangeError("No Date says this");
      },
      parseHTML: (date) => date.getAttribute(dateAttribute),
    },
  }),
  extendNodeSchema: (node) =>
    node.name === name
      ? { leafText: (date: Node) => dateInWords(date.attrs["value"] as string) }
      : {},
  parseHTML: () => [
    {
      tag: `time[${dateAttribute}]`,
      getAttrs: (date) => (isWritten(date.getAttribute(dateAttribute)) ? null : false),
    },
  ],
  renderHTML: ({ node }) => {
    const value = node.attrs["value"] as string;
    return ["time", { [dateAttribute]: value }, dateInWords(value)];
  },
  renderText: () => "\ufffc",
});

/** The Date's value; null for a node that is none. */
export const dateValueIn = (node: Node): string | null =>
  node.type.name === name ? (node.attrs["value"] as string) : null;

/** The same for one as JSON. */
export const dateValueOf = (type: string | undefined, attrs: Record<string, unknown> = {}) =>
  type === name ? (attrs["value"] as string) : null;

export const dateNode = ({ nodes }: Schema, value: string): Node => nodes[name]!.create({ value });

/** A Date that reminds, and what stands in the same line. */
export interface ReminderInText {
  value: string;
  /** The line without it. */
  line: Node;
  /** The id of the synced block it is in; null in none. */
  synced: string | null;
}

/**
 * The Dates with a reminder of their own that still count: none of a to-do that is checked,
 * nor of what stands under it.
 */
export function remindersIn(doc: Node): ReminderInText[] {
  const found: ReminderInText[] = [];
  doc.descendants((node, pos, parent) => {
    if (node.type.name === "taskItem" && node.attrs["checked"] === true) return false;
    const value = dateValueIn(node);
    if (value !== null && spanOf(value)?.remind && parent) {
      const others = parent.children.filter((each) => each !== node);
      const line = parent.type.create(parent.attrs, others);
      found.push({ value, line, synced: syncedAround(doc, pos) });
    }
    return true;
  });
  return found;
}
