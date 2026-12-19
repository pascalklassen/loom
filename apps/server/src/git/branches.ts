// A repository's branches as a new Workspace needs them: origin's copy of a
// branch, fetched one at a time, and where each branch is checked out (git
// checks a branch out in one place only).

import { resolve } from "node:path";
import { runGit, runGitIn } from "./git-runner.ts";

/** origin's copy of `branch`, as last fetched. */
export function originRef(branch: string): string {
  return `refs/remotes/origin/${branch}`;
}

/** Whether the repository has a remote called origin. */
export async function hasOrigin(repoPath: string): Promise<boolean> {
  const { stdout } = await runGitIn(repoPath, ["remote"], { kind: "read" });
  return stdout.split(/\r?\n/).includes("origin");
}

/** Fetches origin's `branch` into `originRef(branch)`; throws as git does. */
export async function fetchBranch(repoPath: string, branch: string): Promise<void> {
  await runGitIn(
    repoPath,
    ["fetch", "--no-tags", "origin", `+refs/heads/${branch}:${originRef(branch)}`],
    { kind: "network" },
  );
}

/** Each checked-out branch's folder, by the branch's name. */
export async function checkouts(repoPath: string): Promise<Map<string, string>> {
  const { stdout } = await runGit(["worktree", "list", "--porcelain", "-z"], {
    cwd: repoPath,
    kind: "read",
  });
  const found = new Map<string, string>();
  let path: string | null = null;
  for (const field of stdout.split("\0")) {
    if (field.startsWith("worktree ")) path = resolve(field.slice("worktree ".length));
    if (field.startsWith("branch refs/heads/") && path) {
      found.set(field.slice("branch refs/heads/".length), path);
    }
  }
  return found;
}
