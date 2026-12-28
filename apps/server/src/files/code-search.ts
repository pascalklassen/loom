// Search in Code: the lines of a checkout that hold a text, found by `git
// grep`. What the person typed reaches git as one argument, as a fixed string.
// git finds the lines; where in a line the matches are, and what a whole word
// is beyond ASCII, is worked out here.

import { StringDecoder } from "node:string_decoder";
import {
  maxFoundLines,
  type CodeSearchInput,
  type FoundInCode,
  type FoundLine,
} from "@loom/contract";
import { CommandError, runGitIn } from "../git/git-runner.ts";

type Query = Omit<CodeSearchInput, "checkout">;

/** Output beyond this ends a search too: a thousand lines of a bundled file can be huge. */
const maxBytes = 8 * 1024 * 1024;

export async function searchCode(
  root: string,
  query: Query,
  signal?: AbortSignal,
): Promise<FoundInCode> {
  // Lines are searched, and no line holds one of these.
  if (/[\0\r\n]/.test(query.text)) return { files: [], stopped: false };
  // Two reads: with `--untracked`, git goes by the folders alone and leaves out
  // a file it knows that `.gitignore` names. A file in both answers the same.
  const [known, unignored] = await Promise.all([
    grep(root, [], query, signal),
    grep(root, ["--untracked"], query, signal),
  ]);
  const byPath = new Map([...known.files, ...unignored.files]);
  const files: FoundInCode["files"] = [];
  let left = maxFoundLines;
  for (const path of [...byPath.keys()].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const lines = byPath.get(path) ?? [];
    if (left === 0) return { files, stopped: true };
    files.push({ path, lines: lines.slice(0, left) });
    if (lines.length > left) return { files, stopped: true };
    left -= lines.length;
  }
  return { files, stopped: known.stopped || unignored.stopped };
}

interface Grepped {
  files: Map<string, FoundLine[]>;
  stopped: boolean;
}

async function grep(
  root: string,
  where: readonly string[],
  query: Query,
  signal: AbortSignal | undefined,
): Promise<Grepped> {
  const found = linesFound(matcher(query));
  const parts = patterns(query.text);
  let bytes = 0;
  let stopped = false;
  await runGitIn(
    root,
    [
      "grep",
      ...where,
      // The person's own git settings don't change what is printed.
      "--no-color",
      "--no-column",
      "--no-recurse-submodules",
      "--line-number",
      "--null",
      "-I",
      ...(query.matchCapitals ? [] : ["--ignore-case"]),
      // Only spares output: for git a word has ASCII letters alone, so it prints
      // more than are whole words here, never fewer. Parts are no words.
      ...(query.wholeWords && parts.length === 1 ? ["--word-regexp"] : []),
      "--fixed-strings",
      ...parts.flatMap((part, i) => [...(i > 0 ? ["--and"] : []), "-e", part]),
    ],
    {
      signal,
      // Capitals beyond ASCII are the same letters only in a UTF-8 locale.
      env: { LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" },
      enough: (piece) => {
        bytes += piece.length;
        // One more than are shown, to know that there are more.
        stopped = found.read(piece) > maxFoundLines || bytes > maxBytes;
        return stopped;
      },
    },
  ).catch((error: unknown) => {
    // git's way to say that nothing matches.
    if (error instanceof CommandError && error.failure === "exit" && error.exitCode === 1) {
      return;
    }
    throw error;
  });
  return { files: found.files, stopped };
}

/**
 * The text as git's patterns, all to be on one line. git hands a fixed string
 * to its regular expressions between `\Q` and `\E`, so a `\E` in the text would
 * end that: such a text is searched for in the parts around it.
 */
function patterns(text: string): string[] {
  return text.split(/(?<=\\)(?=E)/);
}

/** Letters, digits and what is written on them, in any language. */
const wordCharacter = String.raw`[\p{L}\p{M}\p{N}_]`;

function matcher({ text, matchCapitals, wholeWords }: Query): RegExp {
  const exact = text.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);
  return new RegExp(
    wholeWords ? `(?<!${wordCharacter})${exact}(?!${wordCharacter})` : exact,
    matchCapitals ? "gu" : "giu",
  );
}

/**
 * Reads `path NUL line NUL text` lines as git prints them, piece by piece, and
 * keeps those that match. `read` answers how many that are so far. What a stop
 * cuts off at the end is left out.
 */
function linesFound(match: RegExp): { files: Grepped["files"]; read: (piece: Buffer) => number } {
  const files: Grepped["files"] = new Map();
  const decoder = new StringDecoder("utf8");
  let count = 0;
  let rest = "";
  const read = (piece: Buffer) => {
    const more = decoder.write(piece);
    const printed = rest + more;
    let end = 0;
    if (more.includes("\n")) {
      for (const line of printed.matchAll(/([^\0]+)\0(\d+)[\0:]([^\n]*)\n/g)) {
        const [whole, path = "", number, text = ""] = line;
        end = line.index + whole.length;
        const shown = shownLine(text.replace(/\r$/, ""), match);
        if (!shown) continue;
        const lines = files.get(path) ?? [];
        files.set(path, lines);
        lines.push({ line: Number(number), ...shown });
        count += 1;
      }
    }
    rest = printed.slice(end);
    return count;
  };
  return { files, read };
}

/**
 * How much of a line is shown, how many characters of it are in sight in the
 * right sidebar as wide as it first is, and how many come before a first match
 * that would be out of sight.
 */
const maxShown = 300;
const inSight = 25;
const maxBefore = 10;

function shownLine(line: string, match: RegExp): Omit<FoundLine, "line"> | null {
  const all = [...line.matchAll(match)].map((found) => ({
    start: found.index,
    end: found.index + found[0].length,
  }));
  const [first] = all;
  if (!first) return null;
  const indentation = Math.min(line.length - line.trimStart().length, first.start);
  // Cut only where that shows more of the match.
  const cut = first.end - indentation > inSight && first.start - indentation > maxBefore;
  const from = cut ? first.start - maxBefore : indentation;
  const lead = cut ? "…" : "";
  const to = Math.max(from + maxShown, first.end);
  const shift = from - lead.length;
  return {
    text: lead + line.slice(from, to),
    matches: all
      .filter(({ end }) => end <= to)
      .map(({ start, end }) => ({ start: start - shift, end: end - shift })),
  };
}
