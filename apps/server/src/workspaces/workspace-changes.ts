// What a workspace changed (plan step 5.4): its Worktree against the commit where
// it forked from the base branch. Commits, uncommitted edits and new files all
// count, since an agent's work is usually not committed yet.

import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join, normalize, sep } from "node:path";
import type { ChangedFile, FileDiff, ReviewNote } from "@loom/contract";
import { CommandError, runGit } from "../git/git-runner.ts";

/** Files larger than this are shown as too large, not diffed. */
export const maxDiffBytes = 2 * 1024 * 1024;

const longPaths = process.platform === "win32" ? ["-c", "core.longpaths=true"] : [];
const git = (cwd: string, args: string[], input?: string) =>
  runGit([...longPaths, ...args], { cwd, kind: "read", ...(input === undefined ? {} : { input }) });

/** The commit the Worktree's work starts from: where it forked from the base branch. */
export async function forkPoint(worktreePath: string, baseBranch: string): Promise<string> {
  const { stdout } = await git(worktreePath, ["merge-base", `refs/heads/${baseBranch}`, "HEAD"]);
  return stdout.trim();
}

export async function changedFiles(worktreePath: string, base: string): Promise<ChangedFile[]> {
  const [status, counts, untracked] = await Promise.all([
    git(worktreePath, ["diff", "-M", "--name-status", "-z", base]),
    git(worktreePath, ["diff", "-M", "--numstat", "-z", base]),
    git(worktreePath, ["ls-files", "--others", "--exclude-standard", "-z"]),
  ]);

  const files = new Map<string, ChangedFile>();
  const fields = status.stdout.split("\0");
  for (let i = 0; i < fields.length - 1;) {
    const code = fields[i++]!;
    if (code.startsWith("R") || code.startsWith("C")) {
      const oldPath = fields[i++]!;
      const path = fields[i++]!;
      files.set(path, {
        path,
        oldPath,
        status: "renamed",
        additions: 0,
        deletions: 0,
        binary: false,
      });
    } else {
      const path = fields[i++]!;
      const kind = code === "A" ? "added" : code === "D" ? "deleted" : "modified";
      files.set(path, { path, status: kind, additions: 0, deletions: 0, binary: false });
    }
  }

  // numstat -z: "added\tdeleted\tpath\0", or "added\tdeleted\t\0old\0new\0" for a rename.
  const numbers = counts.stdout.split("\0");
  for (let i = 0; i < numbers.length - 1;) {
    const [added, deleted, inline] = numbers[i++]!.split("\t");
    let path = inline ?? "";
    if (path === "") {
      i += 1;
      path = numbers[i++]!;
    }
    const file = files.get(path);
    if (!file) continue;
    if (added === "-") file.binary = true;
    else {
      file.additions = Number(added);
      file.deletions = Number(deleted);
    }
  }

  for (const path of untracked.stdout.split("\0").filter(Boolean)) {
    const text = await readText(join(worktreePath, path));
    files.set(path, {
      path,
      status: "added",
      additions: text.kind === "text" ? lineCount(text.text) : 0,
      deletions: 0,
      binary: text.kind === "binary",
    });
  }
  return [...files.values()].toSorted((a, b) => a.path.localeCompare(b.path));
}

/** The file before (at the fork point) and now (in the Worktree). */
export async function fileDiff(
  worktreePath: string,
  base: string,
  file: ChangedFile,
): Promise<FileDiff> {
  const beforePath = file.oldPath ?? file.path;
  const before =
    file.status === "added" ? null : await gitShow(worktreePath, `${base}:${beforePath}`);
  const after =
    file.status === "deleted" ? null : await readText(join(worktreePath, safePath(file.path)));
  const tooLarge = before?.kind === "too-large" || after?.kind === "too-large";
  const binary = before?.kind === "binary" || after?.kind === "binary";
  return {
    path: file.path,
    original: before?.kind === "text" ? before.text : before === null ? null : "",
    modified: after?.kind === "text" ? after.text : after === null ? null : "",
    unshown: tooLarge ? "too-large" : binary ? "binary" : null,
  };
}

/** The message review notes become: one block per note, in the order given. */
export function notesMessage(notes: readonly ReviewNote[]): string {
  const blocks = notes.map((note) => {
    const lines =
      note.startLine === note.endLine ? `${note.startLine}` : `${note.startLine}-${note.endLine}`;
    return `File: ${note.path}\nLines: ${lines}\nUser comment: ${note.comment.trim().replaceAll(/\r?\n/g, " ")}`;
  });
  const intro =
    notes.length === 1
      ? "I left a note on your changes. Please address it."
      : `I left ${notes.length} notes on your changes. Please address each.`;
  return `${intro}\n\n${blocks.join("\n\n")}`;
}

/** A Worktree-relative path, refused if it leaves the Worktree. */
export function safePath(path: string): string {
  const clean = normalize(path);
  if (isAbsolute(clean) || clean === ".." || clean.startsWith(`..${sep}`)) {
    throw new Error(`${path} is outside the Worktree`);
  }
  return clean;
}

export type Text = { kind: "text"; text: string } | { kind: "binary" } | { kind: "too-large" };

/** A file's text, or why it isn't shown. */
export async function readText(path: string): Promise<Text> {
  const info = await lstat(path);
  if (info.size > maxDiffBytes) return { kind: "too-large" };
  return decode(await readFile(path));
}

async function gitShow(worktreePath: string, spec: string): Promise<Text> {
  try {
    const { stdout: size } = await git(worktreePath, ["cat-file", "-s", spec]);
    if (Number(size.trim()) > maxDiffBytes) return { kind: "too-large" };
    const { stdout } = await git(worktreePath, ["show", spec]);
    return decode(Buffer.from(stdout, "utf8"));
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit")
      return { kind: "text", text: "" };
    throw error;
  }
}

export function decode(bytes: Buffer): Text {
  if (bytes.subarray(0, 8000).includes(0)) return { kind: "binary" };
  return { kind: "text", text: bytes.toString("utf8") };
}

export function lineCount(text: string): number {
  if (text === "") return 0;
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}
