// The person's own git in a Worktree (plan step 8.9, docs/decisions/landing.md):
// its status, a file's staged or unstaged diff, and staging or unstaging files
// or one hunk of a file (plan step 8.10).
// Everything goes through the git runner with argument arrays. Reads pass
// `--no-optional-locks`, so reading the status never rewrites the index, which
// the status feed watches.

import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import type { DiffHunk, DiffSide, GitFile, GitFileDiff, GitStatus } from "@loom/contract";
import { CommandError, runGit } from "../git/git-runner.ts";
import { hunkFits, reversed, withHunk } from "./index-hunk.ts";
import { decode, lineCount, maxDiffBytes, readText, type Text } from "./workspace-changes.ts";

const longPaths = process.platform === "win32" ? ["-c", "core.longpaths=true"] : [];

const read = (cwd: string, args: string[]) =>
  runGit([...longPaths, "--no-optional-locks", ...args], { cwd, kind: "read" });

const write = (cwd: string, args: string[], input?: string) =>
  runGit([...longPaths, "--literal-pathspecs", ...args], {
    cwd,
    kind: "write",
    ...(input === undefined ? {} : { input }),
  });

/** One entry of `git status --porcelain=v2`, before line counts. */
interface Entry {
  path: string;
  oldPath?: string;
  /** The index against HEAD, `.` when unchanged. */
  x: string;
  /** The Worktree against the index, `.` when unchanged. */
  y: string;
  kind: "changed" | "untracked" | "conflicted";
}

/** The Worktree's status, each list sorted by path. */
export async function gitStatus(root: string): Promise<GitStatus> {
  const [entries, stagedCounts, unstagedCounts] = await Promise.all([
    statusEntries(root),
    numstat(root, ["diff", "--cached", "-M", "--numstat", "-z"]),
    numstat(root, ["diff", "--numstat", "-z"]),
  ]);
  const status: GitStatus = { staged: [], unstaged: [], conflicted: [] };
  for (const entry of entries) {
    if (entry.kind === "conflicted") {
      status.conflicted.push(counted(entry.path, "conflicted", unstagedCounts.get(entry.path)));
    } else if (entry.kind === "untracked") {
      status.unstaged.push(await untracked(root, entry.path));
    } else {
      if (entry.x !== ".") {
        const file = counted(entry.path, stagedStatus(entry.x), stagedCounts.get(entry.path));
        status.staged.push(entry.oldPath ? { ...file, oldPath: entry.oldPath } : file);
      }
      if (entry.y !== ".") {
        status.unstaged.push(
          counted(entry.path, unstagedStatus(entry.y), unstagedCounts.get(entry.path)),
        );
      }
    }
  }
  for (const list of Object.values(status)) list.sort(byPath);
  return status;
}

/** One file's staged change (HEAD to the index) or unstaged change (the index to the Worktree). */
export async function gitFileDiff(
  root: string,
  path: string,
  side: DiffSide,
): Promise<GitFileDiff> {
  const entry = (await statusEntries(root, path)).find((candidate) => candidate.path === path);
  let before: Text | null;
  let after: Text | null;
  if (side === "staged") {
    before = await blob(root, `HEAD:${entry?.oldPath ?? path}`);
    after = await blob(root, `:${path}`);
  } else {
    // A conflicted file has no plain index entry: its change starts from the Workspace's side.
    before =
      entry?.kind === "conflicted" ? await blob(root, `:2:${path}`) : await blob(root, `:${path}`);
    after = await worktreeFile(join(root, path));
  }
  const tooLarge = before?.kind === "too-large" || after?.kind === "too-large";
  const binary = before?.kind === "binary" || after?.kind === "binary";
  const original = before === null ? null : before.kind === "text" ? before.text : "";
  const modified = after === null ? null : after.kind === "text" ? after.text : "";
  const unshown = tooLarge ? "too-large" : binary ? "binary" : null;
  const hash = createHash("sha256")
    .update(JSON.stringify([entry?.kind ?? null, original, modified, unshown]))
    .digest("hex");
  return { path, original, modified, unshown, hash };
}

/** Why a hunk couldn't be staged or unstaged; null when it was. */
export type HunkRefusal =
  /** The diff it came from is out of date: the file, the index or HEAD changed since. */
  | "stale"
  /** The file is in conflict, so it has no one index entry to change. */
  | "conflicted"
  /** The file's change isn't text Loom shows: binary, too large, a link, or not UTF-8. */
  | "unshown";

/**
 * Stages one hunk of the file's unstaged diff (`side` "unstaged"), or
 * unstages one of its staged diff (`side` "staged"), when that diff still
 * reads as `diffHash`. The index's new content for the file is built here and
 * written as a blob; no patch is applied.
 */
export async function moveHunk(
  root: string,
  path: string,
  side: DiffSide,
  hunk: DiffHunk,
  diffHash: string,
): Promise<HunkRefusal | null> {
  const diff = await gitFileDiff(root, path, side);
  if (diff.hash !== diffHash) return "stale";
  const entry = (await statusEntries(root, path)).find((candidate) => candidate.path === path);
  if (entry?.kind === "conflicted") return "conflicted";
  if (diff.unshown) return "unshown";
  const original = diff.original ?? "";
  const modified = diff.modified ?? "";
  // A text that wasn't UTF-8 was read with replacement characters: writing it back would change it.
  if (original.includes("\uFFFD") || modified.includes("\uFFFD")) return "unshown";
  if (!hunkFits(original, modified, hunk)) return "stale";

  // Staging: the index (original) takes the Worktree's lines. Unstaging: the
  // index (modified) takes HEAD's lines back.
  const content =
    side === "unstaged"
      ? withHunk(original, modified, hunk)
      : withHunk(modified, original, reversed(hunk));
  // What is left with no lines where the other side has no file is that file's absence.
  const gone = side === "unstaged" ? diff.modified === null : diff.original === null;
  if (gone && content === "") {
    if (side === "unstaged") await stagePaths(root, [path]);
    else await unstagePaths(root, [path]);
    return null;
  }
  const mode = await indexMode(root, path, entry?.oldPath);
  if (mode === null) return "unshown";
  const written = (
    await write(root, ["hash-object", "-w", "--stdin", "--path", path], content)
  ).stdout.trim();
  await write(root, ["update-index", "--add", "--cacheinfo", `${mode},${written},${path}`]);
  return null;
}

/**
 * The mode the file's index entry gets: the index's own, else HEAD's, else a
 * plain or executable file as the Worktree has it. Null for a link or a
 * submodule, whose content isn't lines.
 */
async function indexMode(root: string, path: string, oldPath?: string): Promise<string | null> {
  const listed =
    (await read(root, ["--literal-pathspecs", "ls-files", "--stage", "-z", "--", path])).stdout ||
    (await read(root, ["--literal-pathspecs", "ls-tree", "-z", "HEAD", "--", oldPath ?? path]))
      .stdout;
  // `<mode> <blob> <stage>\t<path>` and `<mode> blob <blob>\t<path>`: the mode comes first.
  let mode = listed.split(" ")[0] ?? "";
  if (mode === "") {
    const info = await lstat(join(root, path)).catch(() => null);
    if (info?.isSymbolicLink()) return null;
    mode = info && info.mode & 0o111 && process.platform !== "win32" ? "100755" : "100644";
  }
  return mode === "100644" || mode === "100755" ? mode : null;
}

/** Stages each path as the Worktree has it, a deletion included. */
export async function stagePaths(root: string, paths: readonly string[] | "all"): Promise<void> {
  if (paths === "all") await write(root, ["add", "--all"]);
  else await write(root, ["add", "--all", "--", ...paths]);
}

/**
 * Puts each path in the index back to HEAD; a staged rename is unstaged with
 * its earlier path, so the old file isn't left staged as deleted.
 */
export async function unstagePaths(root: string, paths: readonly string[] | "all"): Promise<void> {
  if (paths === "all") {
    await write(root, ["reset", "--quiet"]);
    return;
  }
  const entries = await statusEntries(root);
  const renamedFrom = entries.flatMap((entry) =>
    entry.oldPath && paths.includes(entry.path) ? [entry.oldPath] : [],
  );
  await write(root, ["reset", "--quiet", "--", ...paths, ...renamedFrom]);
}

/** Every path the status names: changed, untracked or conflicted. */
export function statusPaths(status: GitStatus): Set<string> {
  return new Set(
    [...status.staged, ...status.unstaged, ...status.conflicted].map((file) => file.path),
  );
}

/**
 * `git status --porcelain=v2 -z`: `1 XY …8 fields… path`, `2 XY …9 fields…
 * path\0oldPath`, `u XY …10 fields… path`, `? path`.
 */
async function statusEntries(root: string, only?: string): Promise<Entry[]> {
  const { stdout } = await read(root, [
    ...(only === undefined ? [] : ["--literal-pathspecs"]),
    "status",
    "--porcelain=v2",
    "-z",
    "--untracked-files=all",
    ...(only === undefined ? [] : ["--", only]),
  ]);
  const fields = stdout.split("\0");
  const entries: Entry[] = [];
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i]!;
    const xy = field.slice(2, 4);
    if (field.startsWith("1 ")) {
      entries.push({ path: pathAfter(field, 8), x: xy[0]!, y: xy[1]!, kind: "changed" });
    } else if (field.startsWith("2 ")) {
      const oldPath = fields[++i]!;
      entries.push({ path: pathAfter(field, 9), oldPath, x: xy[0]!, y: xy[1]!, kind: "changed" });
    } else if (field.startsWith("u ")) {
      entries.push({ path: pathAfter(field, 10), x: xy[0]!, y: xy[1]!, kind: "conflicted" });
    } else if (field.startsWith("? ")) {
      entries.push({ path: field.slice(2), x: ".", y: "?", kind: "untracked" });
    }
  }
  return entries;
}

/** What follows the first `spaces` spaces of a status line: the path, which may hold spaces. */
function pathAfter(line: string, spaces: number): string {
  let at = -1;
  for (let n = 0; n < spaces; n++) at = line.indexOf(" ", at + 1);
  return line.slice(at + 1);
}

interface Counts {
  additions: number;
  deletions: number;
  binary: boolean;
}

/**
 * `git diff --numstat -z`: `added\tdeleted\tpath\0`, or `added\tdeleted\t\0old\0new\0`
 * for a rename; `-` for both counts of a binary file. A later line for a path wins.
 */
async function numstat(root: string, args: string[]): Promise<Map<string, Counts>> {
  const { stdout } = await read(root, args);
  const counts = new Map<string, Counts>();
  const fields = stdout.split("\0");
  for (let i = 0; i < fields.length - 1;) {
    const [added, deleted, inline] = fields[i++]!.split("\t");
    let path = inline ?? "";
    if (path === "") {
      i += 1;
      path = fields[i++]!;
    }
    counts.set(
      path,
      added === "-"
        ? { additions: 0, deletions: 0, binary: true }
        : { additions: Number(added), deletions: Number(deleted), binary: false },
    );
  }
  return counts;
}

function counted(path: string, status: GitFile["status"], counts: Counts | undefined): GitFile {
  return { path, status, additions: 0, deletions: 0, binary: false, ...counts };
}

function stagedStatus(x: string): GitFile["status"] {
  if (x === "A" || x === "C") return "added";
  if (x === "D") return "deleted";
  if (x === "R") return "renamed";
  return "modified";
}

function unstagedStatus(y: string): GitFile["status"] {
  // `A` here is a file added with --intent-to-add.
  if (y === "A") return "added";
  if (y === "D") return "deleted";
  return "modified";
}

/** An untracked file counts its lines as added. */
async function untracked(root: string, path: string): Promise<GitFile> {
  const text = await worktreeFile(join(root, path));
  return {
    path,
    status: "untracked",
    additions: text?.kind === "text" ? lineCount(text.text) : 0,
    deletions: 0,
    binary: text?.kind === "binary",
  };
}

/** A blob of the repository by `git show`'s spec, or null when there is none. */
async function blob(root: string, spec: string): Promise<Text | null> {
  let size: number;
  try {
    size = Number((await read(root, ["cat-file", "-s", spec])).stdout.trim());
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit") return null;
    throw error;
  }
  if (size > maxDiffBytes) return { kind: "too-large" };
  const { stdout } = await read(root, ["show", spec]);
  return decode(Buffer.from(stdout, "utf8"));
}

/** A file of the Worktree, or null when it isn't there. */
async function worktreeFile(path: string): Promise<Text | null> {
  try {
    await lstat(path);
  } catch {
    return null;
  }
  return readText(path);
}

function byPath(a: GitFile, b: GitFile): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
