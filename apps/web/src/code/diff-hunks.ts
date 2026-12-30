// A diff's hunks as the diff editor finds them: its line changes, as line spans
// the server can stage or unstage one at a time.

import type { DiffHunk, LineSpan } from "@loom/contract";
import { t } from "@loom/language";

/**
 * One of Monaco's line changes. An end of 0 marks an empty side, whose start
 * is then the line after which the other side's lines go.
 */
export interface LineChange {
  originalStartLineNumber: number;
  originalEndLineNumber: number;
  modifiedStartLineNumber: number;
  modifiedEndLineNumber: number;
}

export function hunksOf(changes: readonly LineChange[]): DiffHunk[] {
  return changes.map((change) => ({
    original: span(change.originalStartLineNumber, change.originalEndLineNumber),
    modified: span(change.modifiedStartLineNumber, change.modifiedEndLineNumber),
  }));
}

function span(start: number, end: number): LineSpan {
  return end === 0 ? { start: start + 1, end: start + 1 } : { start, end: end + 1 };
}

/** Which lines a hunk is about, in words: the lines it leaves, or those it removes. */
export function hunkWords({ original, modified }: DiffHunk): string {
  if (modified.end > modified.start) return lines(modified);
  return t("code.linesRemoved", { lines: lines(original) });
}

function lines({ start, end }: LineSpan): string {
  return end - start === 1
    ? t("code.line", { from: String(start) })
    : t("code.lines", { from: String(start), to: String(end - 1) });
}

/** The hunk's header as git writes it: where each side's lines start, and how many. */
export function hunkHeader({ original, modified }: DiffHunk): string {
  return `@@ -${side(original)} +${side(modified)} @@`;
}

function side({ start, end }: LineSpan): string {
  const count = end - start;
  // git names an empty side by the line before it, and leaves out a count of one.
  if (count === 0) return `${start - 1},0`;
  return count === 1 ? `${start}` : `${start},${count}`;
}
