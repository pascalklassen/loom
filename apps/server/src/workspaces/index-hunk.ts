// The index content for staging or unstaging one hunk (plan step 8.10,
// docs/decisions/stack-and-tooling.md, Git): the file as the index has it,
// with one hunk's lines taken from the other side. Staging takes them from the
// Worktree; unstaging takes HEAD's back. Lines are counted as the diff editor
// counts them: every \r\n, \r or \n ends one, and the text after the last
// break is a line too, empty when the text ends with a break.

import type { DiffHunk } from "@loom/contract";

/** A text's lines, by where each starts and where its text ends before its break. */
class Lines {
  readonly text: string;
  readonly #starts = [0];
  readonly #ends: number[] = [];

  constructor(text: string) {
    this.text = text;
    for (const lineBreak of text.matchAll(/\r\n|\r|\n/g)) {
      this.#ends.push(lineBreak.index);
      this.#starts.push(lineBreak.index + lineBreak[0].length);
    }
    this.#ends.push(text.length);
  }

  get count(): number {
    return this.#starts.length;
  }

  /** Where line `line` (from 0) starts: the text's end for a line past the last. */
  start(line: number): number {
    return line < this.count ? this.#starts[line]! : this.text.length;
  }

  /** Where line `line`'s text ends, before its break. */
  end(line: number): number {
    return this.#ends[Math.max(0, line)]!;
  }
}

/** Whether the hunk's lines lie within both texts. */
export function hunkFits(original: string, modified: string, hunk: DiffHunk): boolean {
  return (
    hunk.original.end - 1 <= new Lines(original).count &&
    hunk.modified.end - 1 <= new Lines(modified).count
  );
}

/** The same hunk read the other way, from the modified side back to the original. */
export function reversed(hunk: DiffHunk): DiffHunk {
  return { original: hunk.modified, modified: hunk.original };
}

/**
 * `base` with the hunk's original lines replaced by `source`'s modified
 * lines; every other line of `base` stays as it is, line breaks included.
 */
export function withHunk(base: string, source: string, hunk: DiffHunk): string {
  const from = new Lines(base);
  const to = new Lines(source);
  const { original, modified } = hunk;
  const adding = original.start === original.end;
  const removing = modified.start === modified.end;

  // Removing the last lines takes the line break before them too: it ended
  // the line that is now the last.
  const keptUntil =
    removing && original.end - 1 === from.count
      ? from.end(original.start - 2)
      : from.start(original.start - 1);

  let taken = "";
  if (!removing) {
    // Adding after the last line brings the line break that now ends it.
    const takenFrom =
      adding && original.start - 1 === from.count
        ? to.end(modified.start - 2)
        : to.start(modified.start - 1);
    taken = source.slice(takenFrom, to.start(modified.end - 1));
  }

  return base.slice(0, keptUntil) + taken + base.slice(from.start(original.end - 1));
}
