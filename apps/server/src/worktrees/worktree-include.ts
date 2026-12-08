// `.worktreeinclude` (docs/decisions/worktrees.md): gitignored files a new
// Worktree needs but a clean checkout lacks, such as `.env`. Each line is a
// literal path relative to the repository root. An entry is copied from the
// main checkout only if it exists there and git ignores it; a tracked file
// would show up as a change. Entries are copied, never linked, within a budget.
// Nothing here stops a create: every problem becomes a note.
//
// The user's own files are copied as they are, so this module copies with
// `copyFile` rather than Loom's atomic write (the `file-writes` ratchet lists
// it as allowed).

import { copyFile, lstat, mkdir, readdir, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { CommandError, runGit } from "../git/git-runner.ts";

export const includeBudget = { bytes: 2 * 1024 ** 3, entries: 50_000 };

/** Reads the main checkout's `.worktreeinclude`. Blank lines and `#` comments are skipped. */
export async function readIncludeFile(repoPath: string): Promise<string[]> {
  const text = await readFile(join(repoPath, ".worktreeinclude"), "utf8").catch(() => "");
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

interface Planned {
  entry: string;
  files: { from: string; to: string; bytes: number }[];
  dirs: string[];
}

/** Copies what `.worktreeinclude` lists into `worktreePath`. Returns notes for the person. */
export async function copyIncludes(
  repoPath: string,
  worktreePath: string,
  budget = includeBudget,
): Promise<string[]> {
  const entries = await readIncludeFile(repoPath);
  if (entries.length === 0) return [];
  const notes: string[] = [];

  const candidates: { entry: string; isDir: boolean }[] = [];
  for (const raw of entries) {
    const entry = normalize(raw.replaceAll("\\", "/")).replace(/[\\/]+$/, "");
    if (isAbsolute(entry) || entry === ".." || entry.startsWith(`..${sep}`) || entry === ".") {
      notes.push(`Skipped ${raw}: .worktreeinclude takes paths inside the repository`);
      continue;
    }
    if (/[*?[\]]/.test(entry)) {
      notes.push(`Skipped ${raw}: .worktreeinclude takes literal paths, not patterns`);
      continue;
    }
    const info = await lstat(join(repoPath, entry)).catch(() => null);
    if (!info) {
      notes.push(`Skipped ${raw}: it isn't in the main checkout`);
      continue;
    }
    if (info.isSymbolicLink()) {
      notes.push(`Skipped ${raw}: it is a link`);
      continue;
    }
    candidates.push({ entry, isDir: info.isDirectory() });
  }

  const ignored = await ignoredByGit(
    repoPath,
    candidates.map(({ entry, isDir }) => (isDir ? `${entry}/` : entry)),
  );
  let bytesLeft = budget.bytes;
  let entriesLeft = budget.entries;
  for (const { entry, isDir } of candidates) {
    const asGitSees = (isDir ? `${entry}/` : entry).replaceAll("\\", "/");
    if (!ignored.has(asGitSees)) {
      notes.push(`Skipped ${entry}: git doesn't ignore it, so the Worktree already has it`);
      continue;
    }
    const plan = await planCopy(repoPath, worktreePath, entry, { bytesLeft, entriesLeft });
    if (!plan) {
      notes.push(
        `Skipped ${entry}: it is larger than what is left of the 2 GiB, 50,000-file budget`,
      );
      continue;
    }
    try {
      const bytes = plan.files.reduce((sum, file) => sum + file.bytes, 0);
      const count = plan.files.length + plan.dirs.length;
      for (const dir of plan.dirs) await mkdir(dir, { recursive: true });
      for (const file of plan.files) {
        await mkdir(dirname(file.to), { recursive: true });
        await copyFile(file.from, file.to);
      }
      bytesLeft -= bytes;
      entriesLeft -= count;
      notes.push(`Copied ${entry}${isDir ? ` (${plan.files.length} files)` : ""}`);
    } catch (error) {
      notes.push(`Couldn't copy ${entry}: ${(error as Error).message}`);
    }
  }
  return notes;
}

/** The paths, among `paths`, that git ignores in `repoPath`, as given. */
async function ignoredByGit(repoPath: string, paths: string[]): Promise<Set<string>> {
  if (paths.length === 0) return new Set();
  try {
    const { stdout } = await runGit(["check-ignore", "--stdin", "-z"], {
      cwd: repoPath,
      kind: "read",
      input: paths.map((path) => path.replaceAll("\\", "/")).join("\0") + "\0",
    });
    return new Set(stdout.split("\0").filter(Boolean));
  } catch (error) {
    // Exit 1: none of them is ignored.
    if (error instanceof CommandError && error.failure === "exit" && error.exitCode === 1) {
      return new Set();
    }
    throw error;
  }
}

/** What copying `entry` takes, or null once it outgrows what is left of the budget. */
async function planCopy(
  repoPath: string,
  worktreePath: string,
  entry: string,
  left: { bytesLeft: number; entriesLeft: number },
): Promise<Planned | null> {
  const plan: Planned = { entry, files: [], dirs: [] };
  let bytes = 0;
  const visit = async (relative: string): Promise<boolean> => {
    if (plan.files.length + plan.dirs.length >= left.entriesLeft) return false;
    const from = join(repoPath, relative);
    const info = await lstat(from);
    if (info.isSymbolicLink()) return true;
    if (info.isDirectory()) {
      plan.dirs.push(join(worktreePath, relative));
      for (const name of await readdir(from)) {
        if (!(await visit(join(relative, name)))) return false;
      }
    } else if (info.isFile()) {
      bytes += info.size;
      if (bytes > left.bytesLeft) return false;
      plan.files.push({ from, to: join(worktreePath, relative), bytes: info.size });
    }
    return true;
  };
  return (await visit(entry)) ? plan : null;
}
