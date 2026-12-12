// The person's commits on the workspace branch (plan step 8.11,
// docs/decisions/landing.md): what is staged, the commit made of it, the
// branch's recent commits, and the prompt a commit message is drafted from.
// Everything goes through the git runner with argument arrays.

import type { GitCommit } from "@loom/contract";
import { CommandError, runGit } from "../git/git-runner.ts";
import { forkPoint } from "./workspace-changes.ts";

const longPaths = process.platform === "win32" ? ["-c", "core.longpaths=true"] : [];

const read = (cwd: string, args: string[]) =>
  runGit([...longPaths, "--no-optional-locks", ...args], { cwd, kind: "read" });

/** Whether the index differs from HEAD: something is staged. */
export async function hasStaged(root: string): Promise<boolean> {
  try {
    await read(root, ["diff", "--cached", "--quiet", "--no-ext-diff"]);
    return false;
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit" && error.exitCode === 1) {
      return true;
    }
    throw error;
  }
}

/** Whether a merge left files unresolved in the index. */
export async function hasUnresolved(root: string): Promise<boolean> {
  const { stdout } = await read(root, ["ls-files", "--unmerged", "-z"]);
  return stdout.length > 0;
}

/**
 * Commits the index as it is with `message`, under the repository's git
 * identity, without hooks, as Landing's own commit does. Answers the new tip.
 */
export async function commitStaged(root: string, message: string): Promise<string> {
  await runGit([...longPaths, "commit", "--no-verify", "--quiet", "--file=-"], {
    cwd: root,
    kind: "write",
    input: message.endsWith("\n") ? message : `${message}\n`,
  });
  const { stdout } = await read(root, ["rev-parse", "HEAD"]);
  return stdout.trim();
}

/** Fields of one commit in `git log`'s output, split by NUL and ended by RS. */
const logFormat = "--format=%H%x00%s%x00%an%x00%ct%x1e";

/**
 * The commits HEAD reaches, newest first, at most `limit`: those made on the
 * branch since it forked from `baseBranch` are `onBranch`.
 */
export async function recentCommits(
  root: string,
  baseBranch: string,
  limit: number,
  from = "HEAD",
): Promise<GitCommit[]> {
  const [log, fork] = await Promise.all([
    read(root, ["log", `-n${limit}`, logFormat, from, "--"]),
    forkPoint(root, baseBranch).catch(() => null),
  ]);
  const own = fork
    ? new Set(
        (await read(root, ["rev-list", `-n${limit}`, `${fork}..${from}`])).stdout
          .split("\n")
          .filter(Boolean),
      )
    : new Set<string>();
  return log.stdout
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [hash = "", subject = "", author = "", seconds = "0"] = record.split("\0");
      return { hash, subject, author, at: Number(seconds) * 1000, onBranch: own.has(hash) };
    });
}

/** The staged diff given to a model is cut at this many characters. */
const maxDraftDiffChars = 60_000;

/** The prompt a commit message is drafted from: the staged diff and the branch's recent subjects. */
export async function draftPrompt(
  root: string,
  recentSubjects: readonly string[],
): Promise<string> {
  const [stat, diff] = await Promise.all([
    read(root, ["diff", "--cached", "--no-color", "--no-ext-diff", "-M", "--stat"]),
    read(root, ["diff", "--cached", "--no-color", "--no-ext-diff", "-M"]),
  ]);
  const cut = diff.stdout.length > maxDraftDiffChars;
  return [
    "Draft a git commit message for the staged change below.",
    "Answer with the message alone: no preamble, no quotes, no code fence.",
    "Its first line is a subject of at most 72 characters that says what the change does,",
    "in the imperative mood. If the change needs explaining, add a blank line and a short",
    "body wrapped at 72 columns that says why.",
    ...(recentSubjects.length > 0
      ? [
          "",
          "Recent subjects on this branch, for their style:",
          ...recentSubjects.map((s) => `- ${s}`),
        ]
      : []),
    "",
    "The files staged:",
    stat.stdout.trimEnd(),
    "",
    cut ? `The staged diff, cut at ${maxDraftDiffChars} characters:` : "The staged diff:",
    cut ? diff.stdout.slice(0, maxDraftDiffChars) : diff.stdout,
  ].join("\n");
}

/** A model's reply as a commit message: trimmed, out of a code fence if it put one round it. */
export function messageFrom(reply: string): string {
  const trimmed = reply.trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n```$/.exec(trimmed);
  return (fenced ? fenced[1]! : trimmed).trim();
}
