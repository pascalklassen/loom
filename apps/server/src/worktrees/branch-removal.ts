// Deleting a Worktree's branch without losing work (docs/decisions/worktrees.md).
// A branch goes only when its work is in the base branch: merged (its tip is
// an ancestor of the base) or squash-merged (one commit on the base carries
// its whole change). It is deleted by compare-and-delete on the tip just
// checked, so a commit added meanwhile keeps it.
//
// `git branch -d` isn't used: it checks against the main checkout's HEAD,
// which needn't be the base branch, and it calls a squash-merged branch
// unmerged.

import { CommandError, runGit } from "../git/git-runner.ts";

export type BranchFate =
  | { kind: "deleted"; why: "merged" | "squash-merged" }
  /** Its work isn't in the base branch, or it moved while being checked. */
  | { kind: "kept"; why: "unmerged" | "moved" }
  | { kind: "missing" };

export async function removeBranchIfLanded(
  repoPath: string,
  branch: string,
  baseBranch: string,
): Promise<BranchFate> {
  const git = (args: string[]) => runGit(args, { cwd: repoPath, kind: "read" });
  const ref = `refs/heads/${branch}`;
  const tip = await revParse(repoPath, ref);
  if (!tip) return { kind: "missing" };
  const base = await revParse(repoPath, `refs/heads/${baseBranch}`);
  if (!base) return { kind: "kept", why: "unmerged" };

  let why: "merged" | "squash-merged" | null = null;
  if (await succeeds(git(["merge-base", "--is-ancestor", tip, base]))) {
    why = "merged";
  } else if (await isSquashMerged(repoPath, tip, base)) {
    why = "squash-merged";
  }
  if (!why) return { kind: "kept", why: "unmerged" };

  const deleted = await succeeds(
    runGit(["update-ref", "-d", ref, tip], { cwd: repoPath, kind: "write" }),
  );
  return deleted ? { kind: "deleted", why } : { kind: "kept", why: "moved" };
}

/**
 * Whether a commit on `base` carries the branch's whole change: the branch's
 * change since it forked, squashed into one commit, has the same patch id as
 * a commit on `base` (what `git cherry` marks with `-`).
 */
async function isSquashMerged(repoPath: string, tip: string, base: string): Promise<boolean> {
  const git = (args: string[]) => runGit(args, { cwd: repoPath, kind: "read" });
  const forkPoint = (await git(["merge-base", base, tip])).stdout.trim();
  const tree = (await git(["rev-parse", `${tip}^{tree}`])).stdout.trim();
  // The squash commit is never referenced; git's gc drops it.
  const squash = (
    await runGit(
      [
        "-c",
        "user.name=Loom",
        "-c",
        "user.email=loom@localhost",
        "commit-tree",
        tree,
        "-p",
        forkPoint,
        "-m",
        "squash check",
      ],
      { cwd: repoPath, kind: "write" },
    )
  ).stdout.trim();
  const { stdout } = await git(["cherry", base, squash]);
  return stdout.trim().startsWith("-");
}

export async function revParse(repoPath: string, rev: string): Promise<string | null> {
  try {
    const { stdout } = await runGit(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], {
      cwd: repoPath,
      kind: "read",
    });
    return stdout.trim() || null;
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit") return null;
    throw error;
  }
}

async function succeeds(call: Promise<unknown>): Promise<boolean> {
  try {
    await call;
    return true;
  } catch (error) {
    if (error instanceof CommandError && error.failure === "exit") return false;
    throw error;
  }
}
