// What a file tool of Claude Code's changed, from the result the CLI reports
// beside the words the model reads (sdk-tools.d.ts, FileEditOutput and
// FileWriteOutput): the change as hunks with their place in the file.

import type { ToolEdit } from "@loom/contract";
import { z } from "zod";

const fileResult = z.object({
  filePath: z.string().min(1),
  /** Only a Write says it, and gives a new file's text whole. */
  type: z.enum(["create", "update"]).optional(),
  content: z.string().optional(),
  structuredPatch: z.array(
    z.object({
      oldStart: z.int().nonnegative(),
      newStart: z.int().nonnegative(),
      /** Each with ` `, `-` or `+` before it, or `\` for "No newline at end of file". */
      lines: z.array(z.string()),
    }),
  ),
});

/** The edits a tool's result reports; undefined for any other tool, or a failed call. */
export function resultEdits(result: unknown): ToolEdit[] | undefined {
  const parsed = fileResult.safeParse(result);
  if (!parsed.success) return undefined;
  const { filePath: path, type, content, structuredPatch } = parsed.data;
  if (type === "create" && content !== undefined) {
    return [{ path, oldText: "", newText: content, startLine: { old: 0, new: 1 } }];
  }
  if (structuredPatch.length === 0) return undefined;
  return structuredPatch.map(({ oldStart, newStart, lines }) => ({
    path,
    oldText: side(lines, "-"),
    newText: side(lines, "+"),
    startLine: { old: oldStart, new: newStart },
  }));
}

/** One side of a hunk: its own lines and those both sides have. */
function side(lines: readonly string[], own: "-" | "+"): string {
  return lines
    .filter((line) => line.startsWith(own) || line.startsWith(" "))
    .map((line) => `${line.slice(1)}\n`)
    .join("");
}
