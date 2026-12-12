import type { DiffHunk } from "@loom/contract";
import { describe, expect, test } from "vitest";
import { hunkFits, reversed, withHunk } from "./index-hunk.ts";

/** A hunk from lines `[os, oe)` of the original to `[ms, me)` of the modified side. */
const hunk = (os: number, oe: number, ms: number, me: number): DiffHunk => ({
  original: { start: os, end: oe },
  modified: { start: ms, end: me },
});

describe("withHunk builds the index content with one hunk taken over", () => {
  const index = "1\n2\n3\n4\n5\n";
  const worktree = "1\nTWO\n3\n4\nFIVE\n";

  test("the first of two hunks, the second left out", () => {
    expect(withHunk(index, worktree, hunk(2, 3, 2, 3))).toBe("1\nTWO\n3\n4\n5\n");
  });

  test("the second of two hunks, the first left out", () => {
    expect(withHunk(index, worktree, hunk(5, 6, 5, 6))).toBe("1\n2\n3\n4\nFIVE\n");
  });

  test("lines added at the start", () => {
    expect(withHunk("b\nc\n", "a\nb\nc\n", hunk(1, 1, 1, 2))).toBe("a\nb\nc\n");
  });

  test("lines added in the middle, next to a change that stays behind", () => {
    expect(withHunk("a\nb\nc\n", "a\nnew\nb\nC\n", hunk(2, 2, 2, 3))).toBe("a\nnew\nb\nc\n");
  });

  test("lines removed in the middle", () => {
    expect(withHunk("a\nb\nc\nd\n", "a\nd\n", hunk(2, 4, 2, 2))).toBe("a\nd\n");
  });

  test("the last line removed from a file without a final line break", () => {
    expect(withHunk("a\nb", "a", hunk(2, 3, 2, 2))).toBe("a");
  });

  test("a line added after a last line without a line break", () => {
    expect(withHunk("a", "a\nb", hunk(2, 2, 2, 3))).toBe("a\nb");
  });

  test("a final line break added", () => {
    expect(withHunk("a", "a\n", hunk(2, 2, 2, 3))).toBe("a\n");
  });

  test("a new file's lines, into an empty index entry", () => {
    expect(withHunk("", "a\nb\n", hunk(1, 1, 1, 3))).toBe("a\nb\n");
  });

  test("each line keeps its own line break, CRLF or LF", () => {
    expect(withHunk("x\r\ny\r\nz\n", "x\r\nY\r\nz\n", hunk(2, 3, 2, 3))).toBe("x\r\nY\r\nz\n");
  });

  test("unstaging reads the staged hunk the other way: HEAD's lines go back", () => {
    const head = "1\n2\n3\n4\n5\n";
    const staged = "1\nTWO\n3\n4\nFIVE\n";
    expect(withHunk(staged, head, reversed(hunk(2, 3, 2, 3)))).toBe("1\n2\n3\n4\nFIVE\n");
    expect(withHunk("a\nd\n", "a\nb\nc\nd\n", reversed(hunk(2, 4, 2, 2)))).toBe("a\nb\nc\nd\n");
  });
});

describe("hunkFits", () => {
  test("a hunk inside both texts fits", () => {
    expect(hunkFits("a\nb\n", "a\nB\n", hunk(2, 3, 2, 3))).toBe(true);
    // The line after a final line break counts, as the diff editor counts it.
    expect(hunkFits("a\n", "a\nb\n", hunk(2, 3, 2, 4))).toBe(true);
  });

  test("a hunk past the end of either text doesn't", () => {
    expect(hunkFits("a\nb\n", "a\nB\n", hunk(3, 5, 2, 3))).toBe(false);
    expect(hunkFits("a\nb\n", "a\nB\n", hunk(2, 3, 5, 5))).toBe(false);
  });
});
