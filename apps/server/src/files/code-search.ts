// Search in Code: the lines of a checkout that hold a text, found by `git
// grep`. What the person typed reaches git as one argument, as a fixed string.
// git finds the lines; where in a line the matches are, and what a whole word
// is beyond ASCII, is worked out here.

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
  let lines = 0;
  let bytes = 0;
  let stopped = false;
  const output = await runGitIn(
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
      "--fixed-strings",
      ...patterns(query.text),
    ],
    {
      signal,
      // Capitals beyond ASCII are the same letters only in a UTF-8 locale.
      env: { LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" },
      enough: (piece) => {
        bytes += piece.length;
        for (let at = piece.indexOf(10); at !== -1; at = piece.indexOf(10, at + 1)) lines += 1;
        // One more than are shown, to know that there are more.
        stopped = lines > maxFoundLines || bytes > maxBytes;
        return stopped;
      },
    },
  ).catch((error: unknown) => {
    // git's way to say that nothing matches.
    if (error instanceof CommandError && error.failure === "exit" && error.exitCode === 1) {
      return { stdout: "" };
    }
    throw error;
  });
  return { files: parse(output.stdout, matcher(query)), stopped };
}

/**
 * The text as git's patterns. git hands a fixed string to its regular
 * expressions between `\Q` and `\E`, so a `\E` in the text would end that:
 * such a text is searched for in the parts around it, all on one line.
 */
function patterns(text: string): string[] {
  return text.split(/(?<=\\)(?=E)/).flatMap((part, i) => [...(i > 0 ? ["--and"] : []), "-e", part]);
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

/** Reads `path NUL line NUL text` lines; what a stop cut off at the end is left out. */
function parse(stdout: string, match: RegExp): Grepped["files"] {
  const files: Grepped["files"] = new Map();
  for (const [, path = "", line, text = ""] of stdout.matchAll(/([^\0]+)\0(\d+)[\0:]([^\n]*)\n/g)) {
    const shown = shownLine(text.replace(/\r$/, ""), match);
    if (!shown) continue;
    const lines = files.get(path) ?? [];
    files.set(path, lines);
    lines.push({ line: Number(line), ...shown });
  }
  return files;
}

/** How much of a line is shown, and how much of that comes before its first match. */
const maxShown = 300;
const maxBefore = 20;

function shownLine(line: string, match: RegExp): Omit<FoundLine, "line"> | null {
  const all = [...line.matchAll(match)].map((found) => ({
    start: found.index,
    end: found.index + found[0].length,
  }));
  const [first] = all;
  if (!first) return null;
  const indentation = Math.min(line.length - line.trimStart().length, first.start);
  // Cut only where that hides something: a line that fits is shown from its start.
  const cut = line.length - indentation > maxShown && first.start - indentation > maxBefore;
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
