// What adapters share about tool calls: the file edits a call makes, read from
// the input of the common file tools (Write, Edit, MultiEdit), and a heading
// for its approval.

import type { ToolEdit } from "@loom/contract";

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The edits a file tool's input describes; undefined for any other tool. */
export function toolEdits(name: string, input: Record<string, unknown>): ToolEdit[] | undefined {
  const path = text(input.file_path);
  if (!path) return undefined;
  switch (name) {
    case "Write": {
      const content = text(input.content);
      return content === null ? undefined : [{ path, oldText: "", newText: content }];
    }
    case "Edit": {
      const oldText = text(input.old_string);
      const newText = text(input.new_string);
      return oldText === null || newText === null ? undefined : [{ path, oldText, newText }];
    }
    case "MultiEdit": {
      if (!Array.isArray(input.edits)) return undefined;
      const edits: ToolEdit[] = [];
      for (const edit of input.edits as unknown[]) {
        const fields = (edit ?? {}) as Record<string, unknown>;
        const oldText = text(fields.old_string);
        const newText = text(fields.new_string);
        if (oldText === null || newText === null) return undefined;
        edits.push({ path, oldText, newText });
      }
      return edits;
    }
    default:
      return undefined;
  }
}

/** A one-line heading for an approval: the tool and what it acts on. */
export function approvalTitle(name: string, input: Record<string, unknown>): string {
  const subject =
    text(input.file_path) ?? text(input.command) ?? text(input.url) ?? text(input.pattern);
  return subject ? `${name}: ${subject}` : name;
}
